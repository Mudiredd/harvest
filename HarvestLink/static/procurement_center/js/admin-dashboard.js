const body = document.body;
const sidebar = document.querySelector("[data-open-drawer]");
const profileToggle = document.querySelector("[data-profile-toggle]");
const notificationToggle = document.querySelector("[data-notification-toggle]");

function closeAllPopovers(except) {
  document.querySelectorAll("[data-profile-menu], [data-notification-menu]").forEach((menu) => {
    if (menu !== except) {
      menu.hidden = true;
    }
  });
  if (except !== document.querySelector("[data-profile-menu]")) {
    profileToggle?.setAttribute("aria-expanded", "false");
  }
  if (except !== document.querySelector("[data-notification-menu]")) {
    notificationToggle?.setAttribute("aria-expanded", "false");
  }
}

function openDrawer() {
  body.classList.add("drawer-open");
  sidebar?.setAttribute("aria-expanded", "true");
  document.querySelector("[data-close-drawer]")?.focus();
}

function closeDrawer() {
  body.classList.remove("drawer-open");
  sidebar?.setAttribute("aria-expanded", "false");
}

sidebar?.addEventListener("click", openDrawer);
document.querySelectorAll("[data-close-drawer]").forEach((button) => button.addEventListener("click", closeDrawer));

document.querySelector(".admin-drawer-backdrop")?.addEventListener("click", closeDrawer);

profileToggle?.addEventListener("click", (event) => {
  event.stopPropagation();
  const menu = document.querySelector("[data-profile-menu]");
  if (!menu) return;
  const willOpen = menu.hidden;
  closeAllPopovers(menu);
  menu.hidden = !willOpen;
  profileToggle.setAttribute("aria-expanded", String(willOpen));
});

const profileMenu = document.querySelector("[data-profile-menu]");
profileMenu?.addEventListener("click", (event) => {
  const item = event.target.closest("span, a");
  if (!item) return;
  event.preventDefault();
  event.stopPropagation();
  const label = item.textContent.trim().toLowerCase();
  if (label.includes("profile") || label.includes("settings")) {
    window.location.href = "/procurement-center/profile";
  } else if (label.includes("logout")) {
    window.location.href = "/procurement-center/login";
  }
  closeAllPopovers();
});

notificationToggle?.addEventListener("click", (event) => {
  event.stopPropagation();
  const menu = document.querySelector("[data-notification-menu]");
  const willOpen = menu.hidden;
  closeAllPopovers(menu);
  menu.hidden = !willOpen;
  notificationToggle.setAttribute("aria-expanded", String(willOpen));
});

document.addEventListener("click", () => closeAllPopovers());
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeDrawer();
    closeAllPopovers();
  }
});

window.addEventListener("resize", () => {
  if (window.innerWidth > 1024) closeDrawer();
});

try {
  const savedProfile = JSON.parse(localStorage.getItem("harvestlink-admin-profile-preview-v1") || "null");
  if (savedProfile?.name) {
    document.querySelectorAll(".admin-profile-name").forEach((element) => {
      element.textContent = savedProfile.name;
    });
    const initials = savedProfile.name.trim().split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase();
    document.querySelectorAll(".admin-avatar").forEach((element) => {
      element.textContent = initials || "RA";
    });
  }
} catch (_error) {}
