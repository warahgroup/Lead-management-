import Link from "next/link";
import { PasswordForm } from "@/components/PasswordForm";
import { requireShopPage } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function ShopPassword() {
  const shop = await requireShopPage({ allowPasswordChange: true });
  return (
    <main className="center">
      <div className="card narrow" style={{ width: "100%" }}>
        <h1>{shop.must_change_password ? "Set your own password" : "Change password"}</h1>
        <p className="muted">
          {shop.must_change_password
            ? "Welcome! Before you start, please choose a password only you know."
            : "Choose a new password for your shop login."}
        </p>
        <PasswordForm first={shop.must_change_password} />
        {!shop.must_change_password && (
          <p className="small" style={{ marginTop: 16, marginBottom: 0 }}><Link href="/shop">Back</Link></p>
        )}
      </div>
    </main>
  );
}
