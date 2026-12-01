import React, { useEffect, useRef } from 'react';
import './VideoTile.css';

const VideoTile = ({ name = 'Participant', role, isSelf, isMuted, isCameraOff, stream = null }) => {
  const videoRef = useRef(null);

  useEffect(() => {
    if (videoRef.current && stream) {
      videoRef.current.srcObject = stream;
    }
  }, [stream]);

  const initials = name
    .trim()
    .split(/\s+/)
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className={`video-tile${isSelf ? ' video-tile--self' : ' video-tile--remote'}`}>
      {!isCameraOff ? (
        <div className="video-tile__stream">
          {stream ? (
            <>
              <video
                ref={videoRef}
                autoPlay
                muted={isSelf}
                playsInline
                className="video-tile__video"
              />
              {!isSelf && <div className="video-tile__live-scrim" />}
            </>
          ) : (
            <>
              <div className="video-tile__self-bg" />
              <div className="video-tile__silhouette">
                <span className="video-tile__initials">{initials || 'MS'}</span>
              </div>
              <div className="video-tile__pulse-glow" />
            </>
          )}

          {!isSelf && stream && (
            <div className="video-tile__stream-status">
              <span className="stream-status-dot" />
              <span>HD 1080p &bull; Secure P2P</span>
            </div>
          )}
        </div>
      ) : (
        <div className="video-tile__cam-off">
          <div className="cam-off-avatar">{initials || 'MS'}</div>
          <span className="cam-off-label">Camera is turned off</span>
        </div>
      )}

      {/* Floating overlay tag */}
      <div className="video-tile__info-tag">
        <span className="video-tile__name">{name}</span>
        {role && <span className="video-tile__role">&bull; {role}</span>}
        {isMuted && <span className="video-tile__muted-flag">(Muted)</span>}
      </div>
    </div>
  );
};

export default VideoTile;
