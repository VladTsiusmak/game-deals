// Адреса API визначається автоматично: на своєму комп'ютері - локальна, інакше серверна
const API_URL = ["127.0.0.1", "localhost"].includes(location.hostname)
  ? "http://127.0.0.1:8000"
  : "https://api.vladyslav-tsiusmak.politechlinux";
