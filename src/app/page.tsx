import { redirect } from "next/navigation";
import { getAdminSession, getShopSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function Home() {
  if (await getAdminSession()) redirect("/admin");
  if (await getShopSession()) redirect("/shop");
  redirect("/login");
}
