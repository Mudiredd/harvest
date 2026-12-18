(() => {
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const form = $("[data-personal-form]");
  const fields = [$("#profile-full-name"), $("#profile-email"), $("#profile-mobile"), $("#profile-designation")];
  const original = {
    fullName: $("#profile-full-name").value,
    email: $("#profile-email").value,
    mobile: $("#profile-mobile").value,
    designation: $("#profile-designation").value
  };

  function toast(message, error = false) {
    const element = $("[data-profile-toast]");
    element.textContent = message;
    element.classList.toggle("error", error);
    element.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { element.hidden = true; }, 4200);
  }

  function setEditing(editing) {
    fields.forEach((field) => { field.disabled = !editing; });
    $("[data-profile-actions]").hidden = !editing;
    $("[data-personal-form] .profile-section-header")?.removeAttribute("hidden");
  }

  function clearErrors() {
    $("[data-error-name]").textContent = "";
    $("[data-error-email]").textContent = "";
    $("[data-error-mobile]").textContent = "";
  }

  function initials(name) {
    return String(name || "").trim().split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase() || "RA";
  }

  function validate() {
    clearErrors();
    let valid = true;
    const name = $("#profile-full-name").value.trim();
    const email = $("#profile-email").value.trim();
    const mobile = $("#profile-mobile").value.trim();
    if (!name) {
      $("[data-error-name]").textContent = "Full name cannot be empty.";
      valid = false;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      $("[data-error-email]").textContent = "Enter a valid email address.";
      valid = false;
    }
    if (!/^\d{10}$/.test(mobile)) {
      $("[data-error-mobile]").textContent = "Mobile number must contain exactly 10 digits.";
      valid = false;
    }
    return valid;
  }

  $$('[data-edit-profile]').forEach((button) => button.addEventListener("click", () => {
    setEditing(true);
    $("#profile-full-name").focus();
  }));

  $("[data-cancel-profile]").addEventListener("click", () => {
    $("#profile-full-name").value = original.fullName;
    $("#profile-email").value = original.email;
    $("#profile-mobile").value = original.mobile;
    $("#profile-designation").value = original.designation;
    clearErrors();
    setEditing(false);
    toast("Profile changes cancelled.");
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!validate()) {
      toast("Please correct the highlighted fields.", true);
      return;
    }
    const name = $("#profile-full-name").value.trim();
    const email = $("#profile-email").value.trim();
    const mobile = $("#profile-mobile").value.trim();
    const designation = $("#profile-designation").value.trim();

    $("[data-profile-name]").textContent = name;
    $("[data-profile-email]").textContent = email;
    $("[data-profile-phone]").textContent = mobile;
    $("[data-profile-designation]").textContent = designation || "Procurement Centre Administrator";
    $("[data-profile-avatar]").textContent = initials(name);

    original.fullName = name;
    original.email = email;
    original.mobile = mobile;
    original.designation = designation;

    try {
      localStorage.setItem("harvestlink-admin-profile-preview-v1", JSON.stringify({ name, email, mobile, designation }));
    } catch (_error) {}

    setEditing(false);
    toast("Profile changes saved in this browser preview.");
  });

  try {
    const saved = JSON.parse(localStorage.getItem("harvestlink-admin-profile-preview-v1") || "null");
    if (saved) {
      $("#profile-full-name").value = saved.name || original.fullName;
      $("#profile-email").value = saved.email || original.email;
      $("#profile-mobile").value = saved.mobile || original.mobile;
      $("#profile-designation").value = saved.designation || original.designation;
      $("[data-profile-name]").textContent = $("#profile-full-name").value;
      $("[data-profile-email]").textContent = $("#profile-email").value;
      $("[data-profile-phone]").textContent = $("#profile-mobile").value;
      $("[data-profile-designation]").textContent = $("#profile-designation").value;
      $("[data-profile-avatar]").textContent = initials($("#profile-full-name").value);
      original.fullName = $("#profile-full-name").value;
      original.email = $("#profile-email").value;
      original.mobile = $("#profile-mobile").value;
      original.designation = $("#profile-designation").value;
    }
  } catch (_error) {}

  $("#profile-photo").addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast("Choose an image smaller than 5 MB.", true);
      event.target.value = "";
      return;
    }
    const previewUrl = URL.createObjectURL(file);
    const avatar = $("[data-profile-avatar]");
    avatar.style.backgroundImage = `url("${previewUrl}")`;
    avatar.style.backgroundSize = "cover";
    avatar.style.backgroundPosition = "center";
    avatar.textContent = "";
    toast("Profile photo preview applied. No upload occurred.");
  });

  $$('[data-email-notification],[data-sms-notification]').forEach((input) => {
    input.addEventListener("change", () => {
      const label = input.closest(".profile-toggle");
      const text = label?.querySelector("b");
      if (text) text.textContent = input.checked ? "On" : "Off";
      try {
        localStorage.setItem("harvestlink-admin-profile-preferences-v1", JSON.stringify({
          email: $("[data-email-notification]").checked,
          sms: $("[data-sms-notification]").checked,
          language: $("#preferred-language").value
        }));
      } catch (_error) {}
      toast("Preference updated in this browser preview.");
    });
  });

  $("#preferred-language").addEventListener("change", () => {
    try {
      localStorage.setItem("harvestlink-admin-profile-preferences-v1", JSON.stringify({
        email: $("[data-email-notification]").checked,
        sms: $("[data-sms-notification]").checked,
        language: $("#preferred-language").value
      }));
    } catch (_error) {}
    toast("Language preference updated in this browser preview.");
  });

  try {
    const preferences = JSON.parse(localStorage.getItem("harvestlink-admin-profile-preferences-v1") || "null");
    if (preferences) {
      $("[data-email-notification]").checked = preferences.email !== false;
      $("[data-sms-notification]").checked = preferences.sms === true;
      $("#preferred-language").value = preferences.language || "English";
      $("[data-email-notification]").closest(".profile-toggle").querySelector("b").textContent = $("[data-email-notification]").checked ? "On" : "Off";
      $("[data-sms-notification]").closest(".profile-toggle").querySelector("b").textContent = $("[data-sms-notification]").checked ? "On" : "Off";
    }
  } catch (_error) {}

  setEditing(false);
})();
