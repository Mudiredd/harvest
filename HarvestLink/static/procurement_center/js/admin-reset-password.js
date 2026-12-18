(() => {
  const $ = (selector) => document.querySelector(selector);
  const current = $("#current-password");
  const newPassword = $("#new-password");
  const confirmPassword = $("#confirm-password");
  const form = $("[data-reset-password-form]");

  const rules = {
    length: (value) => value.length >= 8,
    uppercase: (value) => /[A-Z]/.test(value),
    lowercase: (value) => /[a-z]/.test(value),
    number: (value) => /\d/.test(value),
    special: (value) => /[^A-Za-z0-9]/.test(value)
  };

  function clearErrors() {
    $("[data-error-current]").textContent = "";
    $("[data-error-new]").textContent = "";
    $("[data-error-confirm]").textContent = "";
    $("[data-form-error]").hidden = true;
    $("[data-form-success]").hidden = true;
    $("[data-current-field] .reset-password-input").classList.remove("invalid");
    $("[data-new-field] .reset-password-input").classList.remove("invalid");
    $("[data-confirm-field] .reset-password-input").classList.remove("invalid");
  }

  function updateRequirements() {
    const value = newPassword.value;
    Object.entries(rules).forEach(([name, check]) => {
      const item = $(`[data-rule="${name}"]`);
      const complete = check(value);
      item.classList.toggle("completed", complete);
      item.querySelector("span").textContent = complete ? "✓" : "○";
      item.querySelector("small").textContent = complete ? "Completed" : "Not completed";
    });
  }

  function validate() {
    clearErrors();
    let valid = true;
    const currentValue = current.value;
    const newValue = newPassword.value;
    const confirmValue = confirmPassword.value;

    if (!currentValue) {
      $("[data-error-current]").textContent = "Current password cannot be empty.";
      $("[data-current-field] .reset-password-input").classList.add("invalid");
      valid = false;
    }

    if (!newValue) {
      $("[data-error-new]").textContent = "New password cannot be empty.";
      $("[data-new-field] .reset-password-input").classList.add("invalid");
      valid = false;
    } else if (!Object.values(rules).every((check) => check(newValue))) {
      $("[data-error-new]").textContent = "New password must satisfy all requirements.";
      $("[data-new-field] .reset-password-input").classList.add("invalid");
      valid = false;
    } else if (currentValue && newValue === currentValue) {
      $("[data-error-new]").textContent = "New password must be different from the current password.";
      $("[data-new-field] .reset-password-input").classList.add("invalid");
      valid = false;
    }

    if (!confirmValue) {
      $("[data-error-confirm]").textContent = "Confirm your new password.";
      $("[data-confirm-field] .reset-password-input").classList.add("invalid");
      valid = false;
    } else if (confirmValue !== newValue) {
      $("[data-error-confirm]").textContent = "Confirm password must match the new password.";
      $("[data-confirm-field] .reset-password-input").classList.add("invalid");
      valid = false;
    }

    if (!valid) {
      $("[data-form-error]").textContent = "Please correct the highlighted password fields.";
      $("[data-form-error]").hidden = false;
      $("[data-form-success]").hidden = true;
    }
    return valid;
  }

  document.querySelectorAll("[data-password-toggle]").forEach((button) => {
    button.addEventListener("click", () => {
      const input = document.getElementById(button.dataset.passwordToggle);
      if (!input) return;
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      button.textContent = show ? "Hide" : "Show";
      button.setAttribute("aria-label", `${show ? "Hide" : "Show"} password`);
    });
  });

  newPassword.addEventListener("input", () => {
    updateRequirements();
    if (newPassword.value) $("[data-error-new]").textContent = "";
  });

  current.addEventListener("input", () => {
    if (current.value) $("[data-error-current]").textContent = "";
  });

  confirmPassword.addEventListener("input", () => {
    if (confirmPassword.value) $("[data-error-confirm]").textContent = "";
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!validate()) return;
    $("[data-form-error]").hidden = true;
    $("[data-form-success]").hidden = false;
    current.value = "";
    newPassword.value = "";
    confirmPassword.value = "";
    updateRequirements();
  });

  updateRequirements();
})();
