import React, { useState, useEffect, useRef } from 'react';
import { FaPlay, FaPause, FaRedo, FaVolumeUp, FaVolumeMute, FaCompass } from 'react-icons/fa';

/**
 * Bilingual Urdu / English AI Voiceover Player with Synchronized 3D Camera Panning
 * Covers Module D: FR-VO-02 & FR-VO-03.
 *
 * - Supports instant Urdu ↔ English switching mid-playback preserving elapsed position
 * - Renders live synced WebVTT captions (muted/accessible)
 * - Drives synchronized 3D camera frame & Interior 360° transitions
 * - Yields immediately when the buyer manually drags/rotates, offering "Resume Auto-Tour"
 */
function VoiceoverPlayer({
    voiceovers = {},
    cameraYielded = false,
    onCameraCue,
    onResumeAutoTour,
    onPlayStart,
}) {
    const hasEn = Boolean(voiceovers?.en);
    const hasUr = Boolean(voiceovers?.ur);
    const [lang, setLang] = useState(hasEn ? 'en' : 'ur');
    const [playing, setPlaying] = useState(false);
    const [muted, setMuted] = useState(false);
    const [elapsedSec, setElapsedSec] = useState(0);
    const lastCueIdxRef = useRef(-1);
    const audioRef = useRef(null);

    const track = voiceovers?.[lang] || voiceovers?.en || voiceovers?.ur || null;
    const cues = Array.isArray(track?.camera_cues) ? track.camera_cues : [];
    const durationSec = Number(track?.duration_sec || 36);

    const activeCueIdx = cues.findIndex((c) => elapsedSec >= c.start_sec && elapsedSec < c.end_sec);
    const activeCue = activeCueIdx >= 0 ? cues[activeCueIdx] : cues[cues.length - 1] || null;

    // Cancel browser speechSynthesis cleanly on unmount or pause
    const stopSpeech = () => {
        if (typeof window !== 'undefined' && window.speechSynthesis) {
            try { window.speechSynthesis.cancel(); } catch {}
        }
        if (audioRef.current) {
            try { audioRef.current.pause(); } catch {}
        }
    };

    useEffect(() => () => stopSpeech(), []);

    // Speak active cue caption via browser speechSynthesis if no pre-rendered MP3 audio_url
    const speakCue = (cue, targetLang) => {
        if (muted || !cue?.caption) return;
        if (track?.audio_url) return;
        if (typeof window === 'undefined' || !window.speechSynthesis || typeof window.SpeechSynthesisUtterance === 'undefined') return;
        try {
            window.speechSynthesis.cancel();
            const utter = new window.SpeechSynthesisUtterance(cue.caption);
            utter.lang = targetLang === 'ur' ? 'ur-PK' : 'en-US';
            window.speechSynthesis.speak(utter);
        } catch {
            // ignore environments without TTS voices
        }
    };

    // Drive playback timer & camera cues
    useEffect(() => {
        if (!playing || !track) return undefined;
        const timer = setInterval(() => {
            setElapsedSec((prev) => {
                const next = prev + 0.5;
                if (next >= durationSec) {
                    setPlaying(false);
                    stopSpeech();
                    return durationSec;
                }
                return next;
            });
        }, 500);
        return () => clearInterval(timer);
    }, [playing, track, durationSec]);

    // Trigger camera cue callback & speech whenever entering a new cue segment
    useEffect(() => {
        if (!playing || activeCueIdx < 0 || !activeCue) return;
        if (lastCueIdxRef.current !== activeCueIdx) {
            lastCueIdxRef.current = activeCueIdx;
            if (!cameraYielded && onCameraCue) {
                onCameraCue(activeCue);
            }
            speakCue(activeCue, lang);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [playing, activeCueIdx, lang, cameraYielded]);

    if (!track) return null;

    const handleTogglePlay = () => {
        if (playing) {
            setPlaying(false);
            stopSpeech();
            return;
        }
        if (elapsedSec >= durationSec) {
            setElapsedSec(0);
            lastCueIdxRef.current = -1;
        }
        setPlaying(true);
        if (onPlayStart) onPlayStart(lang);
        if (track.audio_url && audioRef.current) {
            audioRef.current.currentTime = elapsedSec;
            audioRef.current.muted = muted;
            audioRef.current.play().catch(() => {});
        }
    };

    const handleReplay = () => {
        stopSpeech();
        setElapsedSec(0);
        lastCueIdxRef.current = -1;
        if (onResumeAutoTour) onResumeAutoTour();
        setPlaying(true);
        if (onPlayStart) onPlayStart(lang);
    };

    const handleSwitchLang = (nextLang) => {
        if (nextLang === lang) return;
        stopSpeech();
        setLang(nextLang);
        lastCueIdxRef.current = -1; // Re-speak current timestamp cue in newly selected language
    };

    const handleToggleMute = () => {
        const nextMuted = !muted;
        setMuted(nextMuted);
        if (nextMuted) stopSpeech();
        if (audioRef.current) audioRef.current.muted = nextMuted;
    };

    const pct = Math.min(100, Math.round((elapsedSec / Math.max(1, durationSec)) * 100));

    return (
        <section className="voiceover-bar" aria-label="Bilingual AI Audio Walkthrough">
            {track.audio_url && <audio ref={audioRef} src={track.audio_url} preload="none" />}

            <div className="voiceover-top">
                <div className="voiceover-controls">
                    <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={handleTogglePlay}
                        aria-label={playing ? 'Pause AI voiceover' : 'Play AI voiceover'}
                    >
                        {playing ? <><FaPause aria-hidden="true" /> Pause Tour</> : <><FaPlay aria-hidden="true" /> AI Guided Tour</>}
                    </button>
                    <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={handleReplay}
                        aria-label="Replay AI voiceover"
                    >
                        <FaRedo aria-hidden="true" />
                    </button>
                    <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={handleToggleMute}
                        aria-label={muted ? 'Unmute voiceover' : 'Mute voiceover'}
                    >
                        {muted ? <FaVolumeMute aria-hidden="true" /> : <FaVolumeUp aria-hidden="true" />}
                    </button>
                </div>

                <div className="voiceover-lang-toggle" role="group" aria-label="Voiceover language">
                    {hasEn && (
                        <button
                            type="button"
                            className={`lang-btn${lang === 'en' ? ' active' : ''}`}
                            aria-pressed={lang === 'en'}
                            onClick={() => handleSwitchLang('en')}
                        >
                            English
                        </button>
                    )}
                    {hasUr && (
                        <button
                            type="button"
                            className={`lang-btn${lang === 'ur' ? ' active' : ''}`}
                            aria-pressed={lang === 'ur'}
                            onClick={() => handleSwitchLang('ur')}
                        >
                            اردو (Urdu)
                        </button>
                    )}
                </div>
            </div>

            <div className="voiceover-progress-row">
                <div className="upload-progress-track">
                    <div className="upload-progress-fill" style={{ width: `${pct}%` }} />
                </div>
                <span className="voiceover-time">
                    {Math.floor(elapsedSec)}s / {durationSec}s
                </span>
            </div>

            {activeCue && (
                <div
                    className={`voiceover-caption${lang === 'ur' ? ' rtl' : ''}`}
                    dir={lang === 'ur' ? 'rtl' : 'ltr'}
                    aria-live="polite"
                >
                    {activeCue.caption}
                </div>
            )}

            {playing && cameraYielded && (
                <div className="voiceover-yield-banner">
                    <span>Manual 360° control active — auto-panning paused.</span>
                    <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => {
                            if (onResumeAutoTour) onResumeAutoTour();
                            if (activeCue && onCameraCue) onCameraCue(activeCue);
                        }}
                    >
                        <FaCompass aria-hidden="true" /> Resume Auto-Tour
                    </button>
                </div>
            )}
        </section>
    );
}

export default VoiceoverPlayer;
