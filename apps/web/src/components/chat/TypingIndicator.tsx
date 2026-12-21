export default function TypingIndicator() {
  return (
    <div className="mb-6 flex items-center py-1" role="status" aria-label="Assistant is thinking">
      <div className="assistant-thinking-pill" aria-hidden="true">
        <span className="assistant-thinking-dot" />
        <span className="assistant-thinking-dot" />
        <span className="assistant-thinking-dot" />
      </div>
    </div>
  );
}
