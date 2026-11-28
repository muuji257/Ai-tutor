
import React from "react";

export default function VisualBoard({ visual, heading, drawingSteps = [], highlightTerms = [] }) {
  if (!visual || visual.type === "none") {
    return (
      <div className="visual-board">
        <h3>{heading || "Learning Board"}</h3>
        <p>Follow the explanation and key ideas here.</p>
      </div>
    );
  }

  const nodes = visual.nodes || [];
  const edges = visual.edges || [];
  const bullets = visual.bullets || [];
  const type = visual.type;

  const isCycle = type === "cycle";
  const isTimeline = type === "timeline";
  const isComparison = type === "comparison";

  return (
    <section className="visual-board">
      <div className="visual-board-header">
        <div>
          <span className="visual-board-label">LIVE WHITEBOARD</span>
          <h3>{heading || "Let's understand this"}</h3>
        </div>
        <span className="visual-board-status">● Teaching</span>
      </div>

      {type === "flow" || isCycle || isTimeline ? (
        <div className={`visual-diagram ${type}`}>
          {nodes.map((node, index) => (
            <React.Fragment key={node.id || index}>
              <div
                className={`visual-node visual-node-${index % 4}`}
                style={{ animationDelay: `${index * 0.3}s` }}
              >
                <strong>{node.label}</strong>
                {node.detail && <small>{node.detail}</small>}
              </div>

              {index < nodes.length - 1 && (
                <div className="visual-connector" aria-hidden="true">
                  {isCycle ? "↓" : "→"}
                </div>
              )}
            </React.Fragment>
          ))}
          {isCycle && nodes.length > 1 && (
            <div className="cycle-caption">↻ The process repeats</div>
          )}
        </div>
      ) : null}

      {isComparison && (
        <div className="visual-comparison">
          {nodes.map((node, index) => (
            <div className="comparison-card" key={node.id || index}>
              <h4>{node.label}</h4>
              <p>{node.detail}</p>
            </div>
          ))}
        </div>
      )}

      {type === "labeled" && (
        <div className="visual-labeled">
          {nodes.map((node, index) => (
            <div className="labeled-item" key={node.id || index}>
              <span className="labeled-number">{index + 1}</span>
              <div>
                <strong>{node.label}</strong>
                {node.detail && <p>{node.detail}</p>}
              </div>
            </div>
          ))}
        </div>
      )}

      {bullets.length > 0 && (
        <div className="visual-bullets">
          {bullets.map((bullet, index) => (
            <div key={index} className="visual-bullet">
              <span>✦</span>
              <p>{bullet}</p>
            </div>
          ))}
        </div>
      )}

      {drawingSteps.length > 0 && (
        <div className="drawing-steps">
          <span className="visual-board-label">DRAWING NOTES</span>
          {drawingSteps.map((step, index) => (
            <div key={index} className="drawing-step">
              <span>{index + 1}</span>
              <p>{step}</p>
            </div>
          ))}
        </div>
      )}

      {highlightTerms.length > 0 && (
        <div className="visual-highlights">
          <span className="visual-board-label">REMEMBER THESE</span>
          <div className="highlight-chips">
            {highlightTerms.map((term, index) => (
              <span key={index}>{term}</span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
        }
          
