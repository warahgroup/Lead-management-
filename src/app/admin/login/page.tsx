import Link from "next/link";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/LoginForm";
import { getAdminSession } from "@/lib/auth";
import { config } from "@/lib/config";
import { DEMO } from "@/lib/db/seed";

export const dynamic = "force-dynamic";

export default async function AdminLogin() {
  if (await getAdminSession()) redirect("/admin");
  return (
    <main className="center">
      <div className="card narrow" style={{ width: "100%" }}>
        <div className="brand" style={{ marginBottom: 12 }}><span className="dot" /> Admin</div>
        <h1>Admin login</h1>
        <LoginForm as="admin" demoHint={config.demo && !config.adminLoginId ? DEMO.admin : undefined} />
        <p className="small muted" style={{ marginTop: 16, marginBottom: 0 }}>
          <Link href="/login">Shop login</Link>
        </p>
      </div>
    </main>
  );
}
