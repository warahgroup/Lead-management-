import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function Home() {
  const s = await getSession();
  if (s?.role === "admin") redirect("/admin");
  if (s?.role === "shop") redirect("/shop");
  redirect("/login");
}
