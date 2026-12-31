import type { Session, SupabaseClient } from "@supabase/supabase-js";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  SupabaseClientConfigError,
  getSupabaseClient,
} from "../../lib/supabaseClient";
import { AuthContext, type AuthContextValue } from "./authContext";
import {
  deriveAuthGateStatus,
  getSafeSignInErrorMessage,
} from "./authState";
import {
  MeApiError,
  fetchMe,
  resolveSelectedBaby,
  type MeBaby,
  type MeResponse,
} from "./meApi";

type AuthProviderProps = {
  children: ReactNode;
};

export function AuthProvider({ children }: AuthProviderProps) {
  const clientInit = useMemo<{
    client: SupabaseClient | null;
    errorMessage: string;
  }>(() => {
    try {
      return { client: getSupabaseClient(), errorMessage: "" };
    } catch (error) {
      return {
        client: null,
        errorMessage:
          error instanceof SupabaseClientConfigError
            ? error.message
            : "Authentication is not configured for this environment.",
      };
    }
  }, []);

  const supabase = clientInit.client;

  const [isInitializing, setIsInitializing] = useState(Boolean(supabase));
  const [session, setSession] = useState<Session | null>(null);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [selectedFamilyId, setSelectedFamilyId] = useState<string | null>(null);
  const [selectedBabyId, setSelectedBabyId] = useState<string | null>(null);
  const [isLoadingMe, setIsLoadingMe] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [errorKind, setErrorKind] = useState<
    "none" | "email-unverified" | "error"
  >("none");
  const [errorMessage, setErrorMessage] = useState(clientInit.errorMessage);

  const requestIdRef = useRef(0);
  const activeAbortRef = useRef<AbortController | null>(null);
  const activeUserIdRef = useRef<string | null>(null);

  const resetAuthenticatedData = useCallback(() => {
    activeAbortRef.current?.abort();
    activeAbortRef.current = null;
    requestIdRef.current += 1;
    activeUserIdRef.current = null;
    setMe(null);
    setSelectedFamilyId(null);
    setSelectedBabyId(null);
    setIsLoadingMe(false);
    setErrorKind("none");
  }, []);

  const loadMe = useCallback(
    async (targetSession: Session, requestedFamilyId: string | null) => {
      activeAbortRef.current?.abort();
      const controller = new AbortController();
      activeAbortRef.current = controller;
      const requestId = ++requestIdRef.current;

      setIsLoadingMe(true);
      setErrorKind("none");
      setErrorMessage("");

      let familyIdToRequest = requestedFamilyId;
      let allowFamilyFallback = Boolean(requestedFamilyId);

      while (true) {
        try {
          const result = await fetchMe(targetSession.access_token, {
            familyId: familyIdToRequest,
            signal: controller.signal,
          });

          if (controller.signal.aborted || requestId !== requestIdRef.current) {
            return;
          }

          setMe(result);
          setSelectedFamilyId(result.activeFamily?.id ?? null);
          setSelectedBabyId((currentBabyId) =>
            resolveSelectedBaby(result.babies, currentBabyId)?.id ?? null,
          );
          setIsLoadingMe(false);
          return;
        } catch (error) {
          if (controller.signal.aborted || requestId !== requestIdRef.current) {
            return;
          }

          if (error instanceof MeApiError) {
            if (error.status === 401) {
              resetAuthenticatedData();
              setSession(null);
              setErrorMessage("Your session has expired. Please sign in again.");
              void supabase?.auth.signOut();
              return;
            }

            if (error.code === "EMAIL_NOT_VERIFIED") {
              setMe(null);
              setSelectedFamilyId(null);
              setSelectedBabyId(null);
              setIsLoadingMe(false);
              setErrorKind("email-unverified");
              setErrorMessage(error.message);
              return;
            }

            if (
              error.status === 403 &&
              error.code === "FAMILY_ACCESS_DENIED" &&
              allowFamilyFallback
            ) {
              setSelectedFamilyId(null);
              setSelectedBabyId(null);
              familyIdToRequest = null;
              allowFamilyFallback = false;
              continue;
            }

            setIsLoadingMe(false);
            setErrorKind("error");
            setErrorMessage(error.message);
            return;
          }

          setIsLoadingMe(false);
          setErrorKind("error");
          setErrorMessage(
            "Unable to load your account right now. Please retry.",
          );
          return;
        }
      }
    },
    [resetAuthenticatedData, supabase],
  );

  useEffect(() => {
    if (!supabase) {
      return;
    }

    let isMounted = true;

    const applySession = (nextSession: Session | null, isTokenRefresh = false) => {
      if (!isMounted) {
        return;
      }

      if (!nextSession) {
        const hadUser = activeUserIdRef.current !== null;
        resetAuthenticatedData();
        setSession(null);
        if (hadUser) {
          setErrorMessage("");
        }
        return;
      }

      const previousUserId = activeUserIdRef.current;
      const nextUserId = nextSession.user.id;
      setSession(nextSession);

      if (isTokenRefresh && previousUserId === nextUserId) {
        return;
      }

      if (previousUserId !== nextUserId) {
        activeUserIdRef.current = nextUserId;
        setMe(null);
        setSelectedFamilyId(null);
        setSelectedBabyId(null);
        void loadMe(nextSession, null);
      }
    };

    void supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!isMounted) {
          return;
        }
        if (error) {
          resetAuthenticatedData();
          setSession(null);
          setErrorMessage("Unable to restore your session. Please sign in.");
        } else {
          applySession(data.session ?? null);
        }
      })
      .catch(() => {
        if (!isMounted) {
          return;
        }
        resetAuthenticatedData();
        setSession(null);
        setErrorMessage("Unable to restore your session. Please sign in.");
      })
      .finally(() => {
        if (isMounted) {
          setIsInitializing(false);
        }
      });

    const { data: subscription } = supabase.auth.onAuthStateChange(
      (event, nextSession) => {
        if (!isMounted) {
          return;
        }

        if (event === "SIGNED_OUT") {
          resetAuthenticatedData();
          setSession(null);
          return;
        }

        if (event === "TOKEN_REFRESHED") {
          applySession(nextSession, true);
          return;
        }

        applySession(nextSession, false);
      },
    );

    return () => {
      isMounted = false;
      activeAbortRef.current?.abort();
      subscription.subscription.unsubscribe();
    };
  }, [loadMe, resetAuthenticatedData, supabase]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      if (!supabase) {
        setErrorMessage(clientInit.errorMessage);
        return;
      }

      const trimmedEmail = email.trim();
      if (!trimmedEmail || !password) {
        setErrorMessage("Please enter your email and password.");
        return;
      }

      setIsSigningIn(true);
      setErrorMessage("");

      try {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });

        if (error || !data.session) {
          setErrorMessage(getSafeSignInErrorMessage(error));
          return;
        }

        activeUserIdRef.current = data.session.user.id;
        setSession(data.session);
        setSelectedFamilyId(null);
        setSelectedBabyId(null);
        await loadMe(data.session, null);
      } catch (error) {
        setErrorMessage(getSafeSignInErrorMessage(error));
      } finally {
        setIsSigningIn(false);
      }
    },
    [clientInit.errorMessage, loadMe, supabase],
  );

  const signOut = useCallback(async () => {
    resetAuthenticatedData();
    setSession(null);
    setErrorMessage("");

    try {
      await supabase?.auth.signOut();
    } catch {
      // Local auth state is already cleared.
    }
  }, [resetAuthenticatedData, supabase]);

  const selectFamily = useCallback(
    async (familyId: string) => {
      if (!session || !me) {
        return;
      }

      const isVerifiedMember = me.memberships.some(
        (membership) => membership.familyId === familyId,
      );
      if (!isVerifiedMember) {
        setErrorKind("error");
        setErrorMessage("You do not have access to the requested family.");
        return;
      }

      setSelectedBabyId(null);
      await loadMe(session, familyId);
    },
    [loadMe, me, session],
  );

  const selectBaby = useCallback(
    (babyId: string) => {
      if (!me?.activeFamily) {
        return;
      }

      const validBaby = me.babies.find((baby) => baby.id === babyId);
      if (!validBaby) {
        return;
      }

      setSelectedBabyId(validBaby.id);
    },
    [me],
  );

  const clearFamilySelection = useCallback(async () => {
    if (!session) {
      return;
    }

    setSelectedFamilyId(null);
    setSelectedBabyId(null);
    await loadMe(session, null);
  }, [loadMe, session]);

  const clearBabySelection = useCallback(() => {
    setSelectedBabyId(null);
  }, []);

  const retryLoadAccount = useCallback(async () => {
    if (!session) {
      return;
    }

    await loadMe(session, selectedFamilyId);
  }, [loadMe, selectedFamilyId, session]);

  const memberships = useMemo(() => me?.memberships ?? [], [me]);
  const activeFamily = me?.activeFamily ?? null;
  const babies = useMemo(() => me?.babies ?? [], [me]);
  const activeBaby = useMemo<MeBaby | null>(
    () => (activeFamily ? resolveSelectedBaby(babies, selectedBabyId) : null),
    [activeFamily, babies, selectedBabyId],
  );

  const status = deriveAuthGateStatus({
    isConfigured: Boolean(supabase),
    isInitializing,
    hasSession: Boolean(session),
    isLoadingMe,
    me,
    activeBaby,
    errorKind,
  });

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      session,
      user: session?.user ?? null,
      me,
      memberships,
      activeFamily,
      babies,
      activeBaby,
      errorMessage,
      isSigningIn,
      signIn,
      signOut,
      selectFamily,
      selectBaby,
      clearFamilySelection,
      clearBabySelection,
      retryLoadAccount,
    }),
    [
      status,
      session,
      me,
      memberships,
      activeFamily,
      babies,
      activeBaby,
      errorMessage,
      isSigningIn,
      signIn,
      signOut,
      selectFamily,
      selectBaby,
      clearFamilySelection,
      clearBabySelection,
      retryLoadAccount,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
