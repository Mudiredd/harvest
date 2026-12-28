document.addEventListener("DOMContentLoaded", () => {
  const pass = document.querySelector("[data-print-token-card]");
  const printButton = document.querySelector("[data-pass-print]");
  const downloadButton = document.querySelector("[data-pass-download]");
  const tokenId = document.querySelector("[data-pass-token-id]")?.textContent.trim() || "HarvestLink-Token";
  if (!pass) return;

  const qrContainer = document.querySelector("[data-pass-qr]");
  const bookingId = document.querySelector(".digital-token-fact:nth-child(3) strong")?.textContent.trim() || "";
  if (qrContainer && typeof window.QRCode !== "undefined") {
    new window.QRCode(qrContainer, {
      text: JSON.stringify({ tokenId, bookingId }),
      width: 120,
      height: 120,
      colorDark: "#49384F",
      colorLight: "#FFFFFF",
      correctLevel: window.QRCode.CorrectLevel.M
    });
  } else if (qrContainer) {
    qrContainer.textContent = "QR code unavailable";
    qrContainer.classList.add("qr-unavailable");
  }

  printButton?.addEventListener("click", () => {
    document.body.classList.add("farmer-token-print-mode");
    const cleanup = () => document.body.classList.remove("farmer-token-print-mode");
    window.addEventListener("afterprint", cleanup, { once: true });
    window.print();
    window.setTimeout(cleanup, 1200);
  });

  downloadButton?.addEventListener("click", async () => {
    if (!qrContainer?.querySelector("canvas")) {
      window.alert("The QR code is still preparing. Please try Download Token again shortly.");
      return;
    }
    if (typeof window.html2canvas !== "function") {
      window.alert("The pass download library is unavailable. Use Print Token and choose Save as PDF.");
      return;
    }
    try {
      const canvas = await window.html2canvas(pass, {
        backgroundColor: "#FFFFFF",
        scale: 2,
        useCORS: true,
        logging: false
      });
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("Could not prepare the procurement pass download.");
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${tokenId}.png`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (_error) {
      window.alert("Could not prepare the procurement pass download. Please use Print Token and choose Save as PDF.");
    }
  });
});
