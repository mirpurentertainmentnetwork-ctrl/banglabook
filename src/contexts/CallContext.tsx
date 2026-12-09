import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from './AuthContext';
import { createCallSession, updateCallStatus } from '../services/firestoreService';
import type { CallSession, CallType, UserProfile } from '../types/banglabook';
import { timestampToMs } from '../utils/banglabookLogic';
import { ringtone } from '../utils/ringtone';

interface CallContextValue {
  activeCall: CallSession | null;
  callError: string | null;
  clearCallError: () => void;
  startCall: (targetUser: UserProfile, callType: CallType) => Promise<void>;
  acceptCall: () => Promise<void>;
  declineCall: () => Promise<void>;
  endCall: (elapsedSec?: number) => Promise<void>;
}

const CallContext = createContext<CallContextValue | null>(null);

export function CallProvider({ children }: { children: React.ReactNode }) {
  const { profile } = useAuth();
  const [activeCall, setActiveCall] = useState<CallSession | null>(null);
  const [callError, setCallError] = useState<string | null>(null);
  const peerRef = useRef<UserProfile | null>(null);

  useEffect(() => {
    if (!profile) {
      setActiveCall(null);
      ringtone.stop();
      return;
    }

    const q = query(
      collection(db, 'calls'),
      where('participants', 'array-contains', profile.uid)
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const calls = snap.docs
          .map((d) => d.data() as CallSession)
          .sort((a, b) => timestampToMs(b.createdAt) - timestampToMs(a.createdAt));

        const current = calls.find((c) => c.status === 'ringing' || c.status === 'active') || null;
        setActiveCall(current);

        if (!current) {
          ringtone.stop();
          return;
        }

        if (current.status === 'ringing') {
          if (current.calleeId === profile.uid) {
            ringtone.startIncoming();
          } else {
            ringtone.startOutgoing();
          }
        } else {
          ringtone.stop();
        }
      },
      () => {
        // non-blocking signaling listener
      }
    );

    return () => {
      unsub();
      ringtone.stop();
    };
  }, [profile?.uid]);

  async function startCall(targetUser: UserProfile, callType: CallType) {
    if (!profile) return;
    if (targetUser.uid === profile.uid) return;
    setCallError(null);
    try {
      peerRef.current = targetUser;
      const session = await createCallSession({
        caller: profile,
        callee: targetUser,
        callType,
      });
      setActiveCall(session);
    } catch (err) {
      setCallError(err instanceof Error ? err.message : 'Unable to start call.');
    }
  }

  async function acceptCall() {
    if (!activeCall) return;
    ringtone.stop();
    await updateCallStatus({
      call: activeCall,
      nextStatus: 'active',
    });
  }

  async function declineCall() {
    if (!activeCall || !profile) return;
    ringtone.stop();
    const isIncoming = activeCall.calleeId === profile.uid;
    const peerProfile: UserProfile =
      peerRef.current ||
      ({
        uid: isIncoming ? activeCall.callerId : activeCall.calleeId,
        name: isIncoming ? activeCall.callerName : activeCall.calleeName,
        nameLower: (isIncoming ? activeCall.callerName : activeCall.calleeName).toLowerCase(),
        username: 'member',
        avatarFileId: isIncoming ? activeCall.callerAvatarFileId : activeCall.calleeAvatarFileId,
        visibility: 'public',
      } as UserProfile);
    await updateCallStatus({
      call: activeCall,
      nextStatus: isIncoming ? 'declined' : 'missed',
      durationSec: 0,
      actorProfile: profile,
      peerProfile,
    });
    setActiveCall(null);
  }

  async function endCall(elapsedSec = 0) {
    if (!activeCall || !profile) return;
    ringtone.stop();
    const isCaller = activeCall.callerId === profile.uid;
    const peerProfile: UserProfile =
      peerRef.current ||
      ({
        uid: isCaller ? activeCall.calleeId : activeCall.callerId,
        name: isCaller ? activeCall.calleeName : activeCall.callerName,
        nameLower: (isCaller ? activeCall.calleeName : activeCall.callerName).toLowerCase(),
        username: 'member',
        avatarFileId: isCaller ? activeCall.calleeAvatarFileId : activeCall.callerAvatarFileId,
        visibility: 'public',
      } as UserProfile);
    await updateCallStatus({
      call: activeCall,
      nextStatus: 'ended',
      durationSec: elapsedSec,
      actorProfile: profile,
      peerProfile,
    });
    setActiveCall(null);
  }

  return (
    <CallContext.Provider
      value={{
        activeCall,
        callError,
        clearCallError: () => setCallError(null),
        startCall,
        acceptCall,
        declineCall,
        endCall,
      }}
    >
      {children}
    </CallContext.Provider>
  );
}

export function useCall(): CallContextValue {
  const ctx = useContext(CallContext);
  if (!ctx) throw new Error('useCall must be used inside CallProvider');
  return ctx;
}
