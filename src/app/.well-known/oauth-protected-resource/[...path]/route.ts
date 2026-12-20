// RFC 9728 / RFC 8414 discovery for the agents' OAuth flow (see src/lib/oauth-discovery-route.ts).
import { forwardDiscovery } from "@/lib/oauth-discovery-route";

export const GET = forwardDiscovery;
