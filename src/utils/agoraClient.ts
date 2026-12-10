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
  let appId = 'mock_agora_app_id';
  let token: string | null = null;
  let agoraUid = Number(options.uid) || 12345;

  try {
    const cfg = await fetchAgoraConfig();
    if (cfg.appId) appId = cfg.appId;
    const tokenData = await fetchAgoraToken({
      channelName: options.channelName,
      uid: options.uid,
      role: options.role,
    });
    if (tokenData.appId) appId = tokenData.appId;
    if (tokenData.token) token = tokenData.token;
    if (tokenData.uid) agoraUid = tokenData.uid;
  } catch {
    // fallback to mock handles if token fetch fails
  }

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

  await client.join(appId, options.channelName, token || null, agoraUid);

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
    agoraUid,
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
