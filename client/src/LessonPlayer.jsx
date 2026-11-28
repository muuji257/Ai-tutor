
import React, { useEffect, useRef, useState } from "react";
import VisualBoard from "./VisualBoard.jsx";
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  BookOpen,
  Loader2
} from "lucide-react";

export default function LessonPlayer({
  lesson,
  API,
  voice = "nova",
  language = "English",
  onClose
}) {
  const segments = lesson?.segments || [];

  const [current, setCurrent] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [audioEnabled, setAudioEnabled] = useState(true);

  const audioRef = useRef(null);
  const requestRef = useRef(null);
  const playingRef = useRef(false);

  const segment = segments[current];
  const progress = segments.length
    ? ((current + 1) / segments.length) * 100
    : 0;

  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);

  useEffect(() => {
    return () => {
      playingRef.current = false;
      requestRef.current?.abort();

      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = "";
      }
    };
  }, []);

  async function playSegment(index) {
    if (index < 0 || index >= segments.length) {
      setPlaying(false);
      playingRef.current = false;
      setLoading(false);
      return;
    }

    const selected = segments[index];

    setCurrent(index);
    setError("");

    if (!audioEnabled) {
      setLoading(false);
      return;
    }

    setLoading(true);

    requestRef.current?.abort();

    const controller = new AbortController();
    requestRef.current = controller;

    try {
      const response = await fetch(`${API}/api/speech`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          text: selected.narration,
          voice,
          language
        }),
        signal: controller.signal
      });

      if (!response.ok) {
        throw new Error("Voice generation is unavailable.");
      }

      const blob = await response.blob();
      const audioUrl = URL.createObjectURL(blob);

      if (!playingRef.current || controller.signal.aborted) {
        URL.revokeObjectURL(audioUrl);
        return;
      }

      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = audioUrl;
        audioRef.current.onended = () => {
          URL.revokeObjectURL(audioUrl);

          if (playingRef.current) {
            playSegment(index + 1);
          }
        };

        audioRef.current.onerror = () => {
          URL.revokeObjectURL(audioUrl);
          setPlaying(false);
          playingRef.current = false;
          setLoading(false);
          setError("Audio playback failed. You can still read the lesson.");
        };

        await audioRef.current.play();
      }

      setLoading(false);
    } catch (err) {
      if (err.name === "AbortError") return;

      setLoading(false);
      setPlaying(false);
      playingRef.current = false;
      setError(err.message || "Could not play narration.");
    }
  }

  function startLesson() {
    if (!segments.length) return;

    if (current >= segments.length - 1 && !playing) {
      setCurrent(0);
      setPlaying(true);
      playingRef.current = true;
      playSegment(0);
      return;
    }

    setPlaying(true);
    playingRef.current = true;
    playSegment(current);
  }

  function pauseLesson() {
    setPlaying(false);
    playingRef.current = false;
    requestRef.current?.abort();

    if (audioRef.current) {
      audioRef.current.pause();
    }

    setLoading(false);
  }

  function goTo(index) {
    const next = Math.max(0, Math.min(index, segments.length - 1));

    requestRef.current?.abort();

    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }

    setCurrent(next);

    if (playing) {
      playSegment(next);
    }
  }

  function toggleAudio() {
    setAudioEnabled(previous => {
      const next = !previous;

      if (!next) {
        requestRef.current?.abort();

        if (audioRef.current) {
          audioRef.current.pause();
        }

        setLoading(false);
      }

      return next;
    });
  }

  if (!segments.length) {
    return (
      <div className="lesson-player">
        <p>No lesson segments were generated.</p>
        <button onClick={onClose}>Go back</button>
      </div>
    );
  }

  return (
    <section className="lesson-player">
      <audio ref={audioRef} preload="none" />

      <header className="lesson-player-header">
        <div>
          <span className="lesson-eyebrow">
            YOUR AI CLASSROOM
          </span>
          <h2>{lesson.title || "Your lesson"}</h2>
        </div>

        {onClose && (
          <button
            className="lesson-close"
            onClick={() => {
              pauseLesson();
              onClose();
            }}
          >
            ✕
          </button>
        )}
      </header>

      <div className="lesson-progress">
        <div className="lesson-progress-info">
          <span>Lesson progress</span>
          <span>{current + 1} / {segments.length}</span>
        </div>

        <div className="lesson-progress-track">
          <div
            className="lesson-progress-fill"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>

      <div className="lesson-current-topic">
        <span>NOW TEACHING</span>
        <h3>{segment?.heading}</h3>
        <p>{segment?.narration}</p>
      </div>

      <VisualBoard
        visual={segment?.visual}
        heading={segment?.heading}
        drawingSteps={segment?.drawingSteps}
        highlightTerms={segment?.highlightTerms}
      />

      {error && (
        <div className="lesson-error">
          {error}
        </div>
      )}

      <div className="lesson-controls">
        <button
          className="lesson-secondary-button"
          onClick={() => goTo(current - 1)}
          disabled={current === 0}
          aria-label="Previous segment"
        >
          <SkipBack size={19} />
        </button>

        <button
          className="lesson-play-button"
          onClick={playing ? pauseLesson : startLesson}
          disabled={loading}
        >
          {loading ? (
            <Loader2 className="lesson-spinner" size={22} />
          ) : playing ? (
            <Pause size={22} />
          ) : (
            <Play size={22} />
          )}

          {loading ? "Preparing..." : playing ? "Pause" : "Start teaching"}
        </button>

        <button
          className="lesson-secondary-button"
          onClick={() => goTo(current + 1)}
          disabled={current === segments.length - 1}
          aria-label="Next segment"
        >
          <SkipForward size={19} />
        </button>
      </div>

      <div className="lesson-extra-controls">
        <button onClick={toggleAudio}>
          <Volume2 size={16} />
          {audioEnabled ? "Voice on" : "Voice off"}
        </button>

        <span>
          <BookOpen size={16} />
          {segments.length} lesson sections
        </span>
      </div>

      <div className="lesson-segment-list">
        <h4>Lesson chapters</h4>

        {segments.map((item, index) => (
          <button
            key={item.id || index}
            className={`lesson-segment ${
              index === current ? "active" : ""
            }`}
            onClick={() => goTo(index)}
          >
            <span>{index + 1}</span>
            <div>
              <strong>{item.heading}</strong>
              <small>{item.durationSeconds || 60}s estimated</small>
            </div>
            {index === current && <span>●</span>}
          </button>
        ))}
      </div>
    </section>
  );
    }
       
