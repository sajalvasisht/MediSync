import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { io } from 'socket.io-client';
import { ShieldCheck, Video, Mic, ArrowLeft, Clock, PhoneOff } from 'lucide-react';
import { getDashboardPathForRole, useAuth } from '../../context/AuthContext';
import { getStoredTokens, SOCKET_URL } from '../../services/api';
import {
  endConsultation,
  getAppointmentById,
  issueConsultToken,
  joinConsultation,
} from '../../services/endpoints';
import VideoTile from '../../components/consult/VideoTile';
import Controls from '../../components/consult/Controls';
import ChatPanel from '../../components/consult/ChatPanel';
import Badge from '../../components/common/Badge';
import './ConsultRoom.css';

const ConsultRoom = () => {
  const { roomId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const dashboardPath = getDashboardPathForRole(user?.role);

  const [appointment, setAppointment] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  const [inCall, setInCall] = useState(false);
  const [joining, setJoining] = useState(false);
  const [isMicOn, setIsMicOn] = useState(true);
  const [isVideoOn, setIsVideoOn] = useState(true);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [callSeconds, setCallSeconds] = useState(0);

  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const previewVideoRef = useRef(null);
  const socketRef = useRef(null);
  const pcRef = useRef(null);
  const consultRoomIdRef = useRef(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    getAppointmentById(roomId)
      .then((res) => {
        if (active) setAppointment(res?.appointment || res);
      })
      .catch((err) => {
        if (active) setErrorMsg(err?.message || 'Unable to load consultation.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [roomId]);

  useEffect(() => {
    let active = true;
    if (navigator.mediaDevices?.getUserMedia) {
      navigator.mediaDevices
        .getUserMedia({ video: true, audio: true })
        .then((stream) => {
          if (!active) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          setLocalStream(stream);
        })
        .catch(() => {
          // Camera/mic permission denied or unavailable; fallback to initials tile
        });
    }
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (previewVideoRef.current && localStream) {
      previewVideoRef.current.srcObject = localStream;
    }
  }, [localStream, inCall]);

  useEffect(() => {
    if (!localStream) return;
    localStream.getAudioTracks().forEach((t) => {
      t.enabled = isMicOn;
    });
    localStream.getVideoTracks().forEach((t) => {
      t.enabled = isVideoOn;
    });
  }, [localStream, isMicOn, isVideoOn]);

  useEffect(() => {
    return () => {
      if (localStream) {
        localStream.getTracks().forEach((t) => t.stop());
      }
      if (pcRef.current) {
        pcRef.current.close();
      }
      if (socketRef.current) {
        socketRef.current.disconnect();
      }
    };
  }, [localStream]);

  useEffect(() => {
    let timer;
    if (inCall) {
      timer = setInterval(() => {
        setCallSeconds((s) => s + 1);
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [inCall]);

  const formatTimer = (totalSec) => {
    const mins = Math.floor(totalSec / 60).toString().padStart(2, '0');
    const secs = (totalSec % 60).toString().padStart(2, '0');
    return `${mins}:${secs}`;
  };

  const setupWebRTC = (socket, iceServers, activeRoomId) => {
    const pc = new RTCPeerConnection({ iceServers: iceServers || [] });
    pcRef.current = pc;

    if (localStream) {
      localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));
    }

    pc.ontrack = (event) => {
      if (event.streams?.[0]) {
        setRemoteStream(event.streams[0]);
      }
    };

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        socket.emit('webrtc:ice-candidate', {
          roomId: activeRoomId,
          candidate: event.candidate,
        });
      }
    };

    socket.on('consult:joined', async (payload) => {
      if (payload?.userId === user?.id) return;
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.emit('webrtc:offer', { roomId: activeRoomId, offer });
      } catch {
        // Ignore renegotiation errors
      }
    });

    socket.on('webrtc:offer', async ({ offer }) => {
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(offer));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit('webrtc:answer', { roomId: activeRoomId, answer });
      } catch {
        // Ignore offer errors
      }
    });

    socket.on('webrtc:answer', async ({ answer }) => {
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(answer));
      } catch {
        // Ignore answer errors
      }
    });

    socket.on('webrtc:ice-candidate', async ({ candidate }) => {
      try {
        if (candidate) {
          await pc.addIceCandidate(new RTCIceCandidate(candidate));
        }
      } catch {
        // Ignore ICE candidate errors
      }
    });

    socket.on('consult:participant-left', () => {
      setRemoteStream(null);
    });
  };

  const handleEnterCall = async () => {
    setErrorMsg('');
    setJoining(true);
    try {
      const tokenRes = await issueConsultToken(roomId);
      const joinRes = await joinConsultation(roomId);
      const activeRoomId = joinRes?.roomId || tokenRes?.roomId || roomId;
      consultRoomIdRef.current = activeRoomId;

      const { accessToken } = getStoredTokens();
      const socket = io(SOCKET_URL, {
        auth: { token: accessToken },
        withCredentials: true,
      });
      socketRef.current = socket;

      setupWebRTC(socket, tokenRes?.iceServers, activeRoomId);

      socket.on('connect', () => {
        socket.emit('consult:join', {
          appointmentId: roomId,
          roomToken: tokenRes?.roomToken,
        });
      });

      setInCall(true);
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to enter consultation studio.');
    } finally {
      setJoining(false);
    }
  };

  const handleEndCall = async () => {
    if (localStream) {
      localStream.getTracks().forEach((t) => t.stop());
      setLocalStream(null);
    }
    if (socketRef.current) {
      socketRef.current.emit('consult:leave', {
        appointmentId: roomId,
        roomId: consultRoomIdRef.current,
      });
      socketRef.current.disconnect();
      socketRef.current = null;
    }
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    try {
      await endConsultation(roomId);
    } catch {
      // Non-blocking on exit
    }
    setInCall(false);
    navigate(dashboardPath);
  };

  const isDoctor = user?.role === 'DOCTOR';
  const remoteName = isDoctor
    ? appointment?.patient?.name || 'Patient'
    : appointment?.doctor?.name || 'Clinician';
  const remoteRole = isDoctor ? 'Patient' : appointment?.doctor?.specialty || 'Clinician';
  const selfName = user?.name || 'You';
  const selfInitials = selfName
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  if (loading) {
    return (
      <div className="consult-room-page">
        <div className="waiting-room-container">
          <div className="waiting-card">Loading consultation room...</div>
        </div>
      </div>
    );
  }

  return (
    <div className="consult-room-page">
      {!inCall ? (
        /* ── Waiting Room / Device Pre-check View ── */
        <div className="waiting-room-container">
          <div className="waiting-card">
            <Link to={dashboardPath} className="waiting-back-link">
              <ArrowLeft size={14} />
              <span>Back to Dashboard</span>
            </Link>

            <Badge variant="sage" className="waiting-badge">
              DEVICE PREVIEW &bull; WAITING ROOM
            </Badge>

            <h1 className="waiting-title text-display">Ready to Connect?</h1>
            <p className="waiting-subtitle">
              Room: <span className="font-mono">{roomId}</span> &bull; Check your camera and microphone levels before joining {remoteName}.
            </p>

            {errorMsg && (
              <div className="auth-error-alert" role="alert" style={{ marginBottom: '1rem' }}>
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="device-preview-screen">
              {isVideoOn && localStream ? (
                <video
                  ref={previewVideoRef}
                  autoPlay
                  muted
                  playsInline
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
              ) : isVideoOn ? (
                <div className="preview-active-stream">
                  <div className="preview-silhouette">
                    <span>{selfInitials}</span>
                  </div>
                  <div className="preview-status-pill">
                    <span className="preview-dot" />
                    <span>CAMERA READY</span>
                  </div>
                </div>
              ) : (
                <div className="preview-off-stream">
                  <span>Camera Disabled</span>
                </div>
              )}
            </div>

            {/* Device toggles */}
            <div className="preview-toggles-row">
              <button
                type="button"
                className={`preview-toggle-btn${isMicOn ? ' is-on' : ' is-off'}`}
                onClick={() => setIsMicOn(!isMicOn)}
              >
                <Mic size={16} />
                <span>{isMicOn ? 'Microphone Active' : 'Microphone Muted'}</span>
              </button>

              <button
                type="button"
                className={`preview-toggle-btn${isVideoOn ? ' is-on' : ' is-off'}`}
                onClick={() => setIsVideoOn(!isVideoOn)}
              >
                <Video size={16} />
                <span>{isVideoOn ? 'Camera Active' : 'Camera Disabled'}</span>
              </button>
            </div>

            <button
              type="button"
              className="enter-consult-btn"
              disabled={joining || Boolean(errorMsg)}
              onClick={handleEnterCall}
            >
              <Video size={18} />
              <span>{joining ? 'Connecting...' : 'Enter Consultation Studio'}</span>
            </button>

            <div className="waiting-security-note">
              <ShieldCheck size={16} />
              <span>End-to-end encrypted medical stream. No recording without explicit patient consent.</span>
            </div>
          </div>
        </div>
      ) : (
        /* ── Live Consultation Screen ── */
        <div className="live-call-container">
          {/* Top header bar */}
          <div className="call-top-bar">
            <div className="call-header-left">
              <div className="call-live-indicator">
                <span className="live-pulse" />
                <span>LIVE CONSULT</span>
              </div>
              <span className="call-room-code">Room: {roomId}</span>
            </div>

            <div className="call-timer-chip">
              <Clock size={13} />
              <span>{formatTimer(callSeconds)}</span>
            </div>

            <div className="call-security-pill">
              <ShieldCheck size={14} />
              <span>256-bit Encrypted</span>
            </div>

            <button
              type="button"
              className="call-end-back-btn"
              onClick={handleEndCall}
            >
              <PhoneOff size={14} />
              <span>End Call &amp; Dashboard</span>
            </button>
          </div>

          {/* Video Stage */}
          <div className="video-stage">
            <VideoTile
              name={remoteName}
              role={remoteRole}
              isSelf={false}
              isMuted={false}
              isCameraOff={false}
              stream={remoteStream}
            />

            <VideoTile
              name={`You (${selfName})`}
              isSelf={true}
              isMuted={!isMicOn}
              isCameraOff={!isVideoOn}
              stream={localStream}
            />

            <ChatPanel
              isOpen={isChatOpen}
              onClose={() => setIsChatOpen(false)}
            />
          </div>

          {/* Bottom Floating Controls */}
          <div className="call-bottom-controls">
            <Controls
              isMicOn={isMicOn}
              isVideoOn={isVideoOn}
              onToggleMic={() => setIsMicOn(!isMicOn)}
              onToggleVideo={() => setIsVideoOn(!isVideoOn)}
              onToggleChat={() => setIsChatOpen(!isChatOpen)}
              isChatOpen={isChatOpen}
              onEndCall={handleEndCall}
            />
          </div>
        </div>
      )}
    </div>
  );
};

export default ConsultRoom;
