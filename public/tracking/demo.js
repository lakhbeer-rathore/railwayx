const socket = io();
const form = document.querySelector("#subscription");
const input = document.querySelector("#journey");
const unsubscribe = document.querySelector("#unsubscribe");
const elements = Object.fromEntries(["connection", "message", "movement", "progress", "percent", "last", "next",
  "speed", "coordinates", "eta", "delay"].map(id => [id, document.getElementById(id)]));
const ist = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "medium", timeZone: "Asia/Kolkata" });
const statusLabels = { SCHEDULED: "Awaiting departure", MOVING: "In transit", AT_STATION: "At station",
  COMPLETED: "Journey complete", CANCELLED: "Journey cancelled" };

let selected = null;
let revision = 0;
input.value = new URLSearchParams(location.search).get("journey") ?? "";

function message(text) {
  elements.message.textContent = text;
}

function clearSnapshot() {
  elements.movement.textContent = selected ? "Awaiting snapshot" : "Awaiting journey";
  elements.progress.value = 0;
  elements.percent.textContent = "0%";
  for (const name of ["last", "next", "speed", "coordinates", "eta", "delay"]) elements[name].textContent = "—";
}

function render(snapshot) {
  if (snapshot.journeyId !== selected || snapshot.simulated !== true) return;
  const station = value => value ? `${value.name} (${value.code})` : "—";
  elements.movement.textContent = statusLabels[snapshot.movementStatus];
  elements.progress.value = snapshot.progressPercent;
  elements.percent.textContent = `${snapshot.progressPercent}%`;
  elements.last.textContent = station(snapshot.lastStation);
  elements.next.textContent = station(snapshot.nextStation);
  elements.speed.textContent = `${snapshot.speedKmh} km/h`;
  elements.coordinates.textContent = snapshot.latitude === null || snapshot.longitude === null
    ? "Unavailable for historical timetable routes"
    : `${snapshot.latitude.toFixed(5)}, ${snapshot.longitude.toFixed(5)}`;
  elements.eta.textContent = snapshot.estimatedArrivalAt ? ist.format(new Date(snapshot.estimatedArrivalAt)) : "—";
  elements.delay.textContent = `${snapshot.delayMinutes} min`;
}

async function subscribe() {
  const id = selected;
  const attempt = revision;
  try {
    const response = await socket.timeout(4000).emitWithAck("journey:subscribe", { journeyId: id });
    if (attempt === revision && socket.connected) {
      message(response.ok ? `Showing simulated journey ${id}.` : response.message);
    }
  } catch {
    if (attempt === revision && socket.connected) message("Subscription timed out. Select Subscribe to retry.");
  }
}

function select(id) {
  revision++;
  if (selected !== id) {
    if (selected !== null && socket.connected) socket.emit("journey:unsubscribe", { journeyId: selected });
    selected = id;
    clearSnapshot();
  }
  unsubscribe.disabled = selected === null;
  if (selected === null) message("Unsubscribed.");
  else if (socket.connected) void subscribe();
  else message("The selected journey will subscribe when connected.");
}

form.addEventListener("submit", event => {
  event.preventDefault();
  const id = input.valueAsNumber;
  if (Number.isInteger(id) && id > 0 && id <= 2147483647) select(id);
});
unsubscribe.addEventListener("click", () => select(null));
socket.on("connect", () => {
  elements.connection.textContent = "Connected";
  if (selected !== null) void subscribe();
});
socket.on("connect_error", () => { elements.connection.textContent = "Connection unavailable"; });
socket.on("disconnect", () => {
  revision++;
  elements.connection.textContent = socket.active ? "Reconnecting" : "Disconnected";
  if (!socket.active && selected !== null) message("Reload the page to reconnect.");
});
for (const event of ["snapshot", "position", "eta", "completed", "cancelled"]) {
  socket.on(`tracking:${event}`, render);
}
