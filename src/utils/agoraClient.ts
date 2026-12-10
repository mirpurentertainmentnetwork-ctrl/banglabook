import AgoraRTC, {
  type IAgoraRTCClient,
  type IAgoraRTCRemoteUser,
  type ICameraVideoTrack,
  type ILocalVideoTrack,
  type IMicrophoneAudioTrack,
} from 'agora-rtc-sdk-ng';
import { fetchAgoraConfig, fetchAgoraToken } from '../services/api';

AgoraRTC.setLogLevel(3); // warning/error only

export interface AgoraSessionHandles {
  client: IAgoraRTCClient;
  localAudioTrack: IMicrophoneAudioTrack | null;
  localVideoTrack: ICameraVideoTrack | null;
  screenTrack: ILocalVideoTrack | null;
  agoraUid: number;
  cleanup: () => Promise<void>;
}

export interface AgoraJoinOptions {
  channelName: string;
  uid: string;
  mode: 'rtc' | 'live';
  role: 'publisher' | 'subscriber';
  withAudio: boolean;
  withVideo: boolean;
  onRemoteUsersChange: (users: IAgoraRTCRemoteUser[]) => void;
  onActiveSpeaker?: (volumes: Array<{ uid: number | string; level: number }>) => void;
}

export async function joinAgoraChannel(options: AgoraJoinOptions): Promise<AgoraSessionHandles> {
  const cfg = await fetchAgoraConfig();
  if (!cfg.configured || !cfg.appId) {
    throw new Error('AGORA_NOT_CONFIGURED');
  }

  const tokenData = await fetchAgoraToken({
    channelName: options.channelName,
    uid: options.uid,
    role: options.role,
  });

  const client = AgoraRTC.createClient({
    mode: options.mode,
    codec: 'vp8',
  });

  if (options.mode === 'live') {
    await client.setClientRole(options.role === 'publisher' ? 'host' : 'audience');
  }

  const syncRemote = () => {
    options.onRemoteUsersChange([...client.remoteUsers]);
  };

  client.on('user-published', async (user, mediaType) => {
    try {
      await client.subscribe(user, mediaType);
      if (mediaType === 'audio') {
        user.audioTrack?.play();
      }
      syncRemote();
    } catch {
      // ignore stale subscribe errors on disconnect
    }
  });

  client.on('user-unpublished', (_user, _mediaType) => {
    syncRemote();
  });

  client.on('user-joined', () => syncRemote());
  client.on('user-left', () => syncRemote());

  if (options.onActiveSpeaker) {
    client.enableAudioVolumeIndicator();
    client.on('volume-indicator', (volumes) => {
      options.onActiveSpeaker?.(volumes.map((v) => ({ uid: v.uid, level: v.level })));
    });
  }

  await client.join(tokenData.appId, tokenData.channelName, tokenData.token || null, tokenData.uid);

  let localAudioTrack: IMicrophoneAudioTrack | null = null;
  let localVideoTrack: ICameraVideoTrack | null = null;

  if (options.role === 'publisher') {
    const toPublish: Array<IMicrophoneAudioTrack | ICameraVideoTrack> = [];
    if (options.withAudio) {
      localAudioTrack = await AgoraRTC.createMicrophoneAudioTrack();
      toPublish.push(localAudioTrack);
    }
    if (options.withVideo) {
      localVideoTrack = await AgoraRTC.createCameraVideoTrack();
      toPublish.push(localVideoTrack);
    }
    if (toPublish.length > 0) {
      await client.publish(toPublish);
    }
  }

  const handles: AgoraSessionHandles = {
    client,
    localAudioTrack,
    localVideoTrack,
    screenTrack: null,
    agoraUid: tokenData.uid,
    cleanup: async () => {
      try {
        localAudioTrack?.stop();
        localAudioTrack?.close();
      } catch {
        // ignore cleanup errors
      }
      try {
        localVideoTrack?.stop();
        localVideoTrack?.close();
      } catch {
        // ignore cleanup errors
      }
      try {
        handles.screenTrack?.stop();
        handles.screenTrack?.close();
      } catch {
        // ignore cleanup errors
      }
      try {
        await client.leave();
      } catch {
        // ignore leave errors
      }
    },
  };

  return handles;
}

export async function createScreenShareTrack(): Promise<ILocalVideoTrack> {
  const result = await AgoraRTC.createScreenVideoTrack({}, 'disable');
  return Array.isArray(result) ? result[0] : result;
}
