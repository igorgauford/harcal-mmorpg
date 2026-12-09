import type { AuthClient } from "./AuthClient";

/**
 * Cliente HTTP das rotas sociais (Etapa 10): amigos, clãs, bloqueios,
 * denúncias e perfil público. Usa o access token do AuthClient
 * (nunca segredos — só o token do próprio usuário).
 */
export interface FriendEntry {
  name: string;
  status: "pending" | "accepted";
  direction: "sent" | "received" | null;
  online: boolean;
}

export interface ClanSummary {
  name: string;
  members: number;
}

export interface PublicProfile {
  name: string;
  level: number;
  xp: number;
  appearance: string;
  clan: string | null;
  online: boolean;
}

export class SocialClient {
  constructor(
    private readonly baseUrl: string,
    private readonly auth: AuthClient,
  ) {}

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    withAuth = true,
  ): Promise<T> {
    const response = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        ...(withAuth && this.auth.token
          ? { authorization: `Bearer ${this.auth.token}` }
          : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) {
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      throw new Error(data.error ?? `HTTP ${response.status}`);
    }
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }

  listFriends(): Promise<FriendEntry[]> {
    return this.request<FriendEntry[]>("GET", "/social/friends");
  }

  requestFriend(name: string): Promise<void> {
    return this.request("POST", "/social/friends/request", { name });
  }

  respondFriend(name: string, accept: boolean): Promise<void> {
    return this.request("POST", "/social/friends/respond", { name, accept });
  }

  removeFriend(name: string): Promise<void> {
    return this.request("DELETE", `/social/friends/${encodeURIComponent(name)}`);
  }

  block(name: string): Promise<void> {
    return this.request("POST", "/social/block", { name });
  }

  report(name: string, reason: string): Promise<void> {
    return this.request("POST", "/social/report", { name, reason });
  }

  listClans(): Promise<ClanSummary[]> {
    return this.request<ClanSummary[]>("GET", "/social/clans");
  }

  myClan(): Promise<{ name: string; role: string } | null> {
    return this.request("GET", "/social/clans/mine");
  }

  createClan(name: string): Promise<void> {
    return this.request("POST", "/social/clans", { name });
  }

  joinClan(name: string): Promise<void> {
    return this.request("POST", "/social/clans/join", { name });
  }

  leaveClan(): Promise<void> {
    return this.request("POST", "/social/clans/leave");
  }

  profile(name: string): Promise<PublicProfile> {
    return this.request<PublicProfile>(
      "GET",
      `/social/profile/${encodeURIComponent(name)}`,
      undefined,
      false,
    );
  }
}
