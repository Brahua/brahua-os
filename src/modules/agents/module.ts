// Navigation manifest of `agents` (SPEC-agents v1.1 "Pantallas", A5): «Agentes», after Entreno (70).
// No shortcut (1–8 are taken) and no `bottomNavOrder`, so on the phone it goes under "Más". Only a
// description (client-safe data + icon).
import { Bot } from "lucide-react";
import type { ModuleManifest } from "@/lib/modules";
import { AGENTS_PATH } from "./agents-constants";

export const agentsModule = {
  id: "agents",
  label: "Agentes",
  icon: Bot,
  href: AGENTS_PATH,
  navOrder: 72,
  navGroup: "main",
} satisfies ModuleManifest;
