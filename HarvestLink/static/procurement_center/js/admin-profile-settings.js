(() => {
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const form = $("[data-personal-form]");
  const profileApi = "/procurement-center/api/profile";
  const csrfToken = document.querySelector('meta[name="csrf-token"]')?.content || "";
  const profileStorage = window.sessionStorage;
  const storageScope = document.body.dataset.adminScope || "unknown";
  const preferencesKey = `harvestlink-admin-profile-preferences-v1:${storageScope}`;
  const fields = [$("#profile-full-name"), $("#profile-email")];
  const original = {
    fullName: $("#profile-full-name").value,
    email: $("#profile-email").value,
    mobile: $("#profile-mobile").value,
    designation: $("#profile-designation").value
  };

  $("#profile-mobile").disabled = true;
  $("#profile-designation").disabled = true;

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
    $("#profile-mobile").disabled = true;
    $("#profile-designation").disabled = true;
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
    if (!name) {
      $("[data-error-name]").textContent = "Full name cannot be empty.";
      valid = false;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      $("[data-error-email]").textContent = "Enter a valid email address.";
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

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!validate()) {
      toast("Please correct the highlighted fields.", true);
      return;
    }
    const name = $("#profile-full-name").value.trim();
    const email = $("#profile-email").value.trim();
    const saveButton = form.querySelector('button[type="submit"]');
    saveButton.disabled = true;
    try {
      const response = await window.HarvestAdminCache.requestJSON(profileApi, {
        method: "PUT",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({ name, email }),
      });
      applyProfile(response);
      window.HarvestAdminCache.invalidate("admin.profile");
      setEditing(false);
      toast("Account details saved.");
    } catch (error) {
      toast(error.message || "Profile could not be saved.", true);
    } finally {
      saveButton.disabled = false;
    }
  });

  function applyProfile(profile) {
    $("#profile-full-name").value = profile.name || "";
    $("#profile-email").value = profile.email || "";
    $("#profile-mobile").value = profile.mobile || "";
    $("#profile-designation").value = profile.designation || "—";
    $("[data-photo-preview]").textContent = initials(profile.name);
    $("[data-profile-name]").textContent = profile.name || "";
    $("[data-profile-email]").textContent = profile.email || "";
    $("[data-profile-phone]").textContent = profile.mobile || "—";
    $("[data-profile-designation]").textContent = profile.designation || "—";
    $("[data-profile-centre]").textContent = profile.centre_name || "—";
    $("[data-profile-centre-code]").textContent = profile.centre_code || "—";
    $("[data-profile-avatar]").textContent = initials(profile.name);
    document.querySelectorAll(".admin-centre-name").forEach((element) => { element.textContent = profile.centre_name || ""; });
    document.querySelectorAll(".admin-profile-name").forEach((element) => { element.textContent = profile.name || ""; });
    document.querySelectorAll(".admin-avatar").forEach((element) => { element.textContent = initials(profile.name); });
    Object.assign(original, { fullName: profile.name || "", email: profile.email || "", mobile: profile.mobile || "", designation: profile.designation || "—" });
  }

  async function loadProfile({ refresh = false } = {}) {
    return window.HarvestAdminCache.load("admin.profile", () => window.HarvestAdminCache.requestJSON(profileApi), {
      ttl: 30_000,
      refresh,
      onRefresh: applyProfile,
    }).then(applyProfile);
  }

  loadProfile().catch((error) => window.HarvestAdminCache.reportError(error, () => loadProfile({ refresh: true })));
  window.addEventListener("focus", () => loadProfile({ refresh: true }).catch((error) => window.HarvestAdminCache.reportError(error, () => loadProfile({ refresh: true }))));
  $("#profile-photo").addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast("Choose an image smaller than 5 MB.", true);
      event.target.value = "";
      return;
    }
    const previewUrl = URL.createObjectURL(file);
    const avatar = $("[data-photo-preview]");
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
        profileStorage.setItem(preferencesKey, JSON.stringify({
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
      profileStorage.setItem(preferencesKey, JSON.stringify({
        email: $("[data-email-notification]").checked,
        sms: $("[data-sms-notification]").checked,
        language: $("#preferred-language").value
      }));
    } catch (_error) {}
    toast("Language preference updated in this browser preview.");
  });

  try {
    const preferences = JSON.parse(profileStorage.getItem(preferencesKey) || "null");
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
