// Адреса API: на своєму комп'ютері - локальна, на сервері - той самий сайт (/app/ і API на одному домені)
const API_URL = ["127.0.0.1", "localhost"].includes(location.hostname)
  ? "http://127.0.0.1:8000"
  : location.origin;
