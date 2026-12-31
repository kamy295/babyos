import { useState, type FormEvent } from "react";
import "./auth.css";

type SignInViewProps = {
  errorMessage?: string;
  isSubmitting: boolean;
  onSignIn: (email: string, password: string) => Promise<void>;
};

function SignInView({
  errorMessage = "",
  isSubmitting,
  onSignIn,
}: SignInViewProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void onSignIn(email, password);
  };

  return (
    <main className="auth-shell">
      <section className="auth-card" aria-labelledby="auth-signin-heading">
        <img src="/babyos-logo-new.webp" alt="BabyOS" className="auth-logo" />
        <p className="auth-eyebrow">PRIVATE FAMILY WORKSPACE</p>
        <h1 id="auth-signin-heading">Sign in to BabyOS</h1>
        <p className="auth-description">
          Use your administrator-provided email and password to access your
          family account.
        </p>

        {errorMessage && (
          <p className="auth-error" role="alert">
            {errorMessage}
          </p>
        )}

        <form className="auth-form" onSubmit={handleSubmit}>
          <label className="auth-field">
            <span>Email</span>
            <input
              type="email"
              name="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              disabled={isSubmitting}
              required
            />
          </label>

          <label className="auth-field">
            <span>Password</span>
            <input
              type="password"
              name="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={isSubmitting}
              required
            />
          </label>

          <button
            type="submit"
            className="auth-primary-button"
            disabled={isSubmitting}
          >
            {isSubmitting ? "Signing in..." : "Sign in"}
          </button>
        </form>
      </section>
    </main>
  );
}

export default SignInView;
