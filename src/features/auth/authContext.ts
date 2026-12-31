import type { Session, User } from "@supabase/supabase-js";
import { createContext, useContext } from "react";
import type {
  MeActiveFamily,
  MeBaby,
  MeMembership,
  MeResponse,
} from "./meApi";

export type AuthGateStatus =
  | "loading"
  | "config-error"
  | "unauthenticated"
  | "email-unverified"
  | "no-family"
  | "select-family"
  | "no-baby"
  | "select-baby"
  | "error"
  | "ready";

export type AuthContextValue = {
  status: AuthGateStatus;
  session: Session | null;
  user: User | null;
  me: MeResponse | null;
  memberships: MeMembership[];
  activeFamily: MeActiveFamily | null;
  babies: MeBaby[];
  activeBaby: MeBaby | null;
  errorMessage: string;
  isSigningIn: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  selectFamily: (familyId: string) => Promise<void>;
  selectBaby: (babyId: string) => void;
  clearFamilySelection: () => Promise<void>;
  clearBabySelection: () => void;
  retryLoadAccount: () => Promise<void>;
};

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider.");
  }
  return context;
}
