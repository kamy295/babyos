import { useMemo } from "react";
import type { AuthenticatedApiContext } from "../../lib/authenticatedApi";
import { useAuth } from "./authContext";

export function useAuthenticatedApiContext(): AuthenticatedApiContext {
  const { session, activeFamily, activeBaby, signOut } = useAuth();
  const accessToken = session?.access_token ?? null;
  const familyId = activeFamily?.id ?? null;
  const babyId = activeBaby?.id ?? null;

  return useMemo<AuthenticatedApiContext>(
    () => ({
      getAccessToken: () => accessToken,
      familyId,
      babyId,
      onUnauthorized: () => {
        void signOut();
      },
    }),
    [accessToken, familyId, babyId, signOut],
  );
}
