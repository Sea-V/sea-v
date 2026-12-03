// /js/index.js
(function () {
  "use strict";

  function setLoginMessage(text, color) {
    const loginMsg = document.getElementById("loginMsg");
    if (!loginMsg) return;
    loginMsg.textContent = text;
    loginMsg.style.color = color;
  }

  function openEmailConfirmedModal() {
    const modal = document.getElementById("emailConfirmedModal");
    const overlay = document.getElementById("emailConfirmedOverlay");
    if (!modal || !overlay) {
      // Fall back to the inline message if the modal markup is missing.
      setLoginMessage("Email confirmed — you can log in now.", "#5bbcff");
      return;
    }
    modal.hidden = false;
    overlay.hidden = false;

    const closeBtn = document.getElementById("emailConfirmedClose");
    const continueBtn = document.getElementById("emailConfirmedContinue");
    const close = () => {
      modal.hidden = true;
      overlay.hidden = true;
    };
    closeBtn?.addEventListener("click", close);
    continueBtn?.addEventListener("click", close);
    overlay.addEventListener("click", close);

    // Let the click land in the email field so a returning user can just
    // start typing their password.
    document.querySelector('#loginForm input[type="email"]')?.focus();
  }

  // v579 two-step login: swap the password form for the code form.
  function showCodeStep() {
    const loginForm = document.getElementById("loginForm");
    const mfaForm = document.getElementById("mfaForm");
    if (!mfaForm) return;
    if (loginForm) loginForm.hidden = true;
    mfaForm.hidden = false;
    setLoginMessage("", "#5bbcff");
    document.getElementById("mfaCode")?.focus();
  }

  function initCodeStep() {
    const mfaForm = document.getElementById("mfaForm");
    if (!mfaForm) return;

    mfaForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const code = (document.getElementById("mfaCode")?.value || "").replace(/\s+/g, "");
      if (!/^\d{6}$/.test(code)) {
        setLoginMessage("Enter the 6 digits shown in your authenticator app.", "#ff8fab");
        return;
      }
      setLoginMessage("Checking…", "#5bbcff");
      try {
        await window.SeavAuth.verifyLoginCode(code);
        setLoginMessage("Signed in. Redirecting…", "#5bbcff");
        window.SeavAuth.redirectAfterLogin();
      } catch (err) {
        console.error("[SEA-V] Two-step code failed:", err);
        setLoginMessage("That code didn't work. Codes change every 30 seconds — try the current one.", "#ff8fab");
      }
    });

    document.getElementById("mfaCancel")?.addEventListener("click", async (e) => {
      e.preventDefault();
      await window.SeavAuth.logout();
      window.location.replace("index.html");
    });

    // Arriving signed in but still owing the code (a protected page sent
    // us back, or the tab was refreshed mid-login).
    window.SeavAuth.whenReady().then(async () => {
      if (window.SeavAuth.isAuthenticated() && (await window.SeavAuth.needsSecondFactor())) {
        showCodeStep();
      }
    });
  }

  // v647: "Resend confirmation email" after a login refused for an
  // unconfirmed address. Uses the email typed in the form.
  function initLoginResend() {
    const btn = document.getElementById("btnLoginResend");
    if (!btn) return;
    btn.addEventListener("click", async () => {
      const email = document.getElementById("loginEmail")?.value?.trim() || "";
      if (!email) {
        setLoginMessage("Enter your email address first.", "#ff8fab");
        return;
      }
      btn.disabled = true;
      try {
        await window.SeavAuth.resendConfirmationEmail(email);
        setLoginMessage("New confirmation email sent. Check your inbox and spam folder.", "#5bbcff");
      } catch (err) {
        console.error("[SEA-V] Resend confirmation failed:", err);
        const tooSoon = /seconds|rate|too many/i.test(String(err?.message || ""));
        setLoginMessage(
          tooSoon ? "An email was sent a moment ago. Wait a minute, then try again." : "That didn't send. Check your connection and try again.",
          "#ff8fab"
        );
      } finally {
        btn.disabled = false;
      }
    });
  }

  function initIndexAuth() {
    initCodeStep();
    const loginForm = document.getElementById("loginForm");
    const resetLink = document.getElementById("forgotPasswordLink");

    const storedNotice = sessionStorage.getItem("seav_auth_notice");
    if (storedNotice) {
      setLoginMessage(storedNotice, "#ff8fab");
      sessionStorage.removeItem("seav_auth_notice");
    }

    const params = new URLSearchParams(window.location.search);
    if (params.get("confirmed") === "1") {
      openEmailConfirmedModal();
      // Drop ?confirmed=1 from the URL so refreshing (or sharing the link)
      // doesn't reopen the modal.
      window.history.replaceState({}, document.title, window.location.pathname);
    }

    if (loginForm) {
      loginForm.addEventListener("submit", async (e) => {
        e.preventDefault();

        const email = loginForm.querySelector('input[type="email"]')?.value?.trim();
        const password = document.getElementById("loginPassword")?.value || "";

        if (!email || !password) {
          setLoginMessage("Enter your email and password.", "#ff8fab");
          return;
        }

        setLoginMessage("Signing in…", "#5bbcff");

        try {
          await window.SeavAuth.whenReady();
          await window.SeavAuth.loginWithPassword(email, password);
          if (await window.SeavAuth.needsSecondFactor()) {
            showCodeStep();
            return;
          }
          try {
            await window.SeavAuth.ensureProfileRow(window.SeavAuth.getUser());
          } catch (profileErr) {
            console.warn("[SEA-V] Profile bootstrap on login:", profileErr);
          }
          setLoginMessage("Signed in. Redirecting…", "#5bbcff");
          window.SeavAuth.redirectAfterLogin();
        } catch (err) {
          console.error("[SEA-V] Login failed:", err);
          setLoginMessage(window.SeavAuth.authErrorMessage(err), "#ff8fab");
          const notConfirmed = String(err?.message || "").toLowerCase().includes("email not confirmed");
          const resendWrap = document.getElementById("loginResendWrap");
          if (resendWrap) resendWrap.hidden = !notConfirmed;
        }
      });
    }

    initLoginResend();

    if (resetLink) {
      resetLink.addEventListener("click", async (e) => {
        e.preventDefault();
        const email = loginForm?.querySelector('input[type="email"]')?.value?.trim();
        if (!email) {
          setLoginMessage("Enter your email above, then click reset password.", "#ff8fab");
          return;
        }
        try {
          await window.SeavAuth.whenReady();
          await window.SeavAuth.requestPasswordReset(email);
          setLoginMessage("Password reset email sent (if an account exists).", "#5bbcff");
        } catch (err) {
          setLoginMessage(window.SeavAuth.authErrorMessage(err), "#ff8fab");
        }
      });
    }

    const toggle = document.getElementById("togglePassword");
    const password = document.getElementById("loginPassword");
    if (toggle && password) {
      toggle.addEventListener("change", () => {
        password.type = toggle.checked ? "text" : "password";
      });
    }
  }

  document.addEventListener("DOMContentLoaded", initIndexAuth);
})();
