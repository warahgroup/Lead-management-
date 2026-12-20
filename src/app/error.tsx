"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="center">
      <div className="card narrow" style={{ width: "100%", textAlign: "center" }}>
        <h1>Something went wrong</h1>
        <p className="muted">Please try again. If it keeps happening, reload the page.</p>
        <button className="btn" onClick={reset}>Try again</button>
      </div>
    </main>
  );
}
