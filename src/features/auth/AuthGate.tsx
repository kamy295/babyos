import type { ReactNode } from "react";
import { useAuth, type AuthContextValue } from "./authContext";
import SignInView from "./SignInView";
import "./auth.css";

type AuthGateViewProps = {
  auth: AuthContextValue;
  children: ReactNode;
};

export function AuthGateView({ auth, children }: AuthGateViewProps) {
  if (auth.status === "loading") {
    return (
      <main className="auth-shell">
        <section className="auth-card" role="status" aria-live="polite">
          <img src="/babyos-logo-new.webp" alt="BabyOS" className="auth-logo" />
          <h1>Loading BabyOS...</h1>
          <p className="auth-description">Checking your session and family access.</p>
        </section>
      </main>
    );
  }

  if (auth.status === "config-error") {
    return (
      <main className="auth-shell">
        <section className="auth-card" role="alert">
          <img src="/babyos-logo-new.webp" alt="BabyOS" className="auth-logo" />
          <h1>Authentication unavailable</h1>
          <p className="auth-description">
            {auth.errorMessage ||
              "Authentication is not configured for this environment."}
          </p>
        </section>
      </main>
    );
  }

  if (auth.status === "unauthenticated") {
    return (
      <SignInView
        errorMessage={auth.errorMessage}
        isSubmitting={auth.isSigningIn}
        onSignIn={auth.signIn}
      />
    );
  }

  if (auth.status === "email-unverified") {
    return (
      <main className="auth-shell">
        <section className="auth-card" role="alert">
          <img src="/babyos-logo-new.webp" alt="BabyOS" className="auth-logo" />
          <h1>Verify your email</h1>
          <p className="auth-description">
            {auth.errorMessage ||
              "Please verify your email address before accessing family data."}
          </p>
          <div className="auth-actions">
            <button
              type="button"
              className="auth-secondary-button"
              onClick={() => void auth.signOut()}
            >
              Sign out
            </button>
          </div>
        </section>
      </main>
    );
  }

  if (auth.status === "error") {
    return (
      <main className="auth-shell">
        <section className="auth-card" role="alert">
          <img src="/babyos-logo-new.webp" alt="BabyOS" className="auth-logo" />
          <h1>Unable to load your account</h1>
          <p className="auth-description">
            {auth.errorMessage || "Please try again in a moment."}
          </p>
          <div className="auth-actions">
            <button
              type="button"
              className="auth-primary-button"
              onClick={() => void auth.retryLoadAccount()}
            >
              Retry
            </button>
            <button
              type="button"
              className="auth-secondary-button"
              onClick={() => void auth.signOut()}
            >
              Sign out
            </button>
          </div>
        </section>
      </main>
    );
  }

  if (auth.status === "no-family") {
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <img src="/babyos-logo-new.webp" alt="BabyOS" className="auth-logo" />
          <h1>No family assigned</h1>
          <p className="auth-description">
            Your account does not belong to any family yet. Please contact your
            BabyOS administrator.
          </p>
          <div className="auth-actions">
            <button
              type="button"
              className="auth-secondary-button"
              onClick={() => void auth.signOut()}
            >
              Sign out
            </button>
          </div>
        </section>
      </main>
    );
  }

  if (auth.status === "select-family") {
    return (
      <main className="auth-shell">
        <section className="auth-card" aria-labelledby="select-family-heading">
          <img src="/babyos-logo-new.webp" alt="BabyOS" className="auth-logo" />
          <p className="auth-eyebrow">FAMILY SELECTION</p>
          <h1 id="select-family-heading">Choose a family</h1>
          <p className="auth-description">
            Your account belongs to multiple families. Select which one to open.
          </p>
          <div className="auth-choice-list">
            {auth.memberships.map((membership) => (
              <button
                key={membership.familyId}
                type="button"
                className="auth-choice-button"
                onClick={() => void auth.selectFamily(membership.familyId)}
              >
                <strong>{membership.familyName}</strong>
                <span>{membership.role}</span>
              </button>
            ))}
          </div>
          <div className="auth-actions">
            <button
              type="button"
              className="auth-secondary-button"
              onClick={() => void auth.signOut()}
            >
              Sign out
            </button>
          </div>
        </section>
      </main>
    );
  }

  if (auth.status === "no-baby") {
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <img src="/babyos-logo-new.webp" alt="BabyOS" className="auth-logo" />
          <h1>No baby in this family</h1>
          <p className="auth-description">
            {auth.activeFamily?.name ?? "This family"} does not have a baby
            profile configured yet.
          </p>
          <div className="auth-actions">
            {auth.memberships.length > 1 && (
              <button
                type="button"
                className="auth-secondary-button"
                onClick={() => void auth.clearFamilySelection()}
              >
                Switch family
              </button>
            )}
            <button
              type="button"
              className="auth-secondary-button"
              onClick={() => void auth.signOut()}
            >
              Sign out
            </button>
          </div>
        </section>
      </main>
    );
  }

  if (auth.status === "select-baby") {
    return (
      <main className="auth-shell">
        <section className="auth-card" aria-labelledby="select-baby-heading">
          <img src="/babyos-logo-new.webp" alt="BabyOS" className="auth-logo" />
          <p className="auth-eyebrow">{auth.activeFamily?.name}</p>
          <h1 id="select-baby-heading">Choose a baby</h1>
          <p className="auth-description">
            Select which baby profile to view in {auth.activeFamily?.name}.
          </p>
          <div className="auth-choice-list">
            {auth.babies.map((baby) => (
              <button
                key={baby.id}
                type="button"
                className="auth-choice-button"
                onClick={() => auth.selectBaby(baby.id)}
              >
                <strong>{baby.name}</strong>
              </button>
            ))}
          </div>
          <div className="auth-actions">
            {auth.memberships.length > 1 && (
              <button
                type="button"
                className="auth-secondary-button"
                onClick={() => void auth.clearFamilySelection()}
              >
                Switch family
              </button>
            )}
            <button
              type="button"
              className="auth-secondary-button"
              onClick={() => void auth.signOut()}
            >
              Sign out
            </button>
          </div>
        </section>
      </main>
    );
  }

  return (
    <>
      <div className="auth-context-bar" aria-label="Active account context">
        <div className="auth-context-summary">
          <span className="auth-context-email">
            {auth.me?.user.email ?? "Signed in"}
          </span>
          {auth.activeFamily && (
            <span className="auth-context-pill">{auth.activeFamily.name}</span>
          )}
          {auth.activeBaby && (
            <span className="auth-context-pill">{auth.activeBaby.name}</span>
          )}
        </div>
        <div className="auth-context-actions">
          {auth.memberships.length > 1 && (
            <button
              type="button"
              className="auth-link-button"
              onClick={() => void auth.clearFamilySelection()}
            >
              Switch family
            </button>
          )}
          {auth.babies.length > 1 && (
            <button
              type="button"
              className="auth-link-button"
              onClick={() => auth.clearBabySelection()}
            >
              Switch baby
            </button>
          )}
          <button
            type="button"
            className="auth-link-button"
            onClick={() => void auth.signOut()}
          >
            Sign out
          </button>
        </div>
      </div>
      {children}
    </>
  );
}

type AuthGateProps = {
  children: ReactNode;
};

export function AuthGate({ children }: AuthGateProps) {
  const auth = useAuth();
  return <AuthGateView auth={auth}>{children}</AuthGateView>;
}

export default AuthGate;
