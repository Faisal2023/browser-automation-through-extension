export {};

const message = document.getElementById('status')!;

navigator.mediaDevices
  .getUserMedia({ audio: true })
  .then((stream) => {
    stream.getTracks().forEach((track) => track.stop());
    message.textContent = 'Microphone allowed. Close this tab and hold the mic button in AURA.';
  })
  .catch(() => {
    message.textContent = 'Microphone blocked. Allow it from the icon in the address bar, then reload.';
  });
