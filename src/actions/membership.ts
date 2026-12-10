"use server";

import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";

/** «Hazte socio» desde la página de cuotas: lleva al alta con la modalidad elegida. */
export async function joinMembershipAction(formData: FormData) {
  const plan = await prisma.membershipPlan.findUnique({ where: { slug: String(formData.get("plan") ?? "") } });
  redirect(plan?.active ? `/socios/alta?plan=${plan.slug}` : "/socios?error=plan");
}
