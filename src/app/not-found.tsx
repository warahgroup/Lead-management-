import Link from "next/link";

export default function NotFound() {
  return (
    <main className="center">
      <div className="card narrow" style={{ width: "100%", textAlign: "center" }}>
        <h1>Page not found</h1>
        <p className="muted">This page doesn&apos;t exist.</p>
        <Link className="btn" href="/">Go to home</Link>
      </div>
    </main>
  );
}
