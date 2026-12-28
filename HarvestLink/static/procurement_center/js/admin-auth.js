document.querySelectorAll("[data-password-target]").forEach((button) => {
  button.addEventListener("click", () => {
    const input = document.getElementById(button.dataset.passwordTarget);
    if (!input) return;

    const showPassword = input.type === "password";
    input.type = showPassword ? "text" : "password";
    button.textContent = showPassword ? "Hide" : "Show";
    button.setAttribute("aria-label", showPassword ? "Hide password" : "Show password");
  });
});

document.querySelectorAll("[data-admin-auth-form]").forEach((form) => {
  form.addEventListener("submit", (event) => {
    if (form.matches("[data-admin-login-form]")) return;
    const message = form.querySelector("[data-preview-message]");
    if (message) message.classList.remove("visible");
  });
});

const adminLoginForm = document.querySelector("form[data-admin-login-form]");
const adminLoginDialog = document.querySelector("[data-admin-login-loading]");

if (adminLoginForm instanceof HTMLFormElement && adminLoginDialog instanceof HTMLDialogElement) {
  const submitButton = adminLoginForm.querySelector('button[type="submit"]');
  const title = adminLoginDialog.querySelector("#admin-login-loading-title");
  const copy = adminLoginDialog.querySelector("#admin-login-loading-copy");
  const errorMessage = adminLoginForm.querySelector("[data-admin-login-error]");

  adminLoginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!adminLoginForm.reportValidity() || adminLoginForm.dataset.submitting === "true") return;
    if (!(submitButton instanceof HTMLButtonElement) || !title || !copy) return;

    adminLoginForm.dataset.submitting = "true";
    submitButton.disabled = true;
    submitButton.setAttribute("aria-busy", "true");
    submitButton.dataset.originalText = submitButton.textContent.trim();
    submitButton.textContent = "Verifying…";
    if (errorMessage) {
      errorMessage.hidden = true;
      errorMessage.classList.remove("visible");
    }
    title.textContent = "Welcome to HarvestLink!";
    copy.textContent = "Verifying your admin credentials...";
    adminLoginDialog.showModal();

    try {
      const response = await fetch(adminLoginForm.action, {
        method: "POST",
        body: new FormData(adminLoginForm),
        headers: { Accept: "application/json" },
        credentials: "same-origin",
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Email or password is incorrect, or this account has no active centre assignment.");

      title.textContent = "Login successful! Welcome back.";
      copy.textContent = "Opening your Admin Dashboard...";
      window.requestAnimationFrame(() => window.location.assign(result.redirect_url));
    } catch (error) {
      adminLoginDialog.close();
      if (errorMessage) {
        errorMessage.textContent = error instanceof Error ? error.message : "Unable to sign in. Please try again.";
        errorMessage.hidden = false;
        errorMessage.classList.add("visible");
      }
      adminLoginForm.dataset.submitting = "false";
      submitButton.disabled = false;
      submitButton.removeAttribute("aria-busy");
      submitButton.textContent = submitButton.dataset.originalText || "Login";
    }
  });
}
