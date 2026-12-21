import Link from "next/link";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/LoginForm";
import { getShopSession } from "@/lib/auth";
import { config } from "@/lib/config";
import { DEMO } from "@/lib/db/seed";

export const dynamic = "force-dynamic";

export default async function ShopLogin() {
  // Check the shop in the database, not only the cookie, so an old cookie can't bounce between here and /shop.
  if (await getShopSession()) redirect("/shop");
  return (
    <main className="center">
      <div className="card narrow" style={{ width: "100%" }}>
        <div className="brand" style={{ marginBottom: 12 }}><span className="dot" /> Shop WhatsApp Assistant</div>
        <h1>Log in to your shop</h1>
        <p className="muted">Use the login ID and password you were given.</p>
        <LoginForm as="shop" demoHint={config.demo ? DEMO.shop : undefined} />
        <p className="small muted" style={{ marginTop: 16, marginBottom: 0 }}>
          <Link href="/admin/login">Admin login</Link>
        </p>
      </div>
    </main>
  );
}
