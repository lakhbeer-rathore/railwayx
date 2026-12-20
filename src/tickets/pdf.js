const amount = paise => "INR " + (paise / 100).toFixed(2);
const dateTime = value => !value ? "Unavailable" : new Intl.DateTimeFormat("en-IN", {
  dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Kolkata",
}).format(new Date(value)) + " IST";
const schedule = (date,time) => time ? [date,time.slice(0,5),"IST"].join(" ") : "Unavailable";

function ticketFilename(pnr) {
  return "RailwayX-" + String(pnr).replace(/[^a-z0-9]/gi,"").slice(0,32) + ".pdf";
}

function renderTicket(booking) {
  const PDFDocument = require("pdfkit");
  return new Promise((resolve,reject) => {
    const doc = new PDFDocument({ size:"A4",margin:44,info:{ Title:"RailwayX Electronic Reservation Ticket" } });
    const chunks = [];
    doc.on("data",chunk => chunks.push(chunk));
    doc.once("end",() => resolve(Buffer.concat(chunks)));
    doc.once("error",reject);
    const { train,segment,passengers,fare } = booking;
    doc.font("Helvetica-Bold").fontSize(25).fillColor("#12314c").text("RailwayX");
    doc.fontSize(17).text("Electronic Reservation Ticket");
    doc.moveDown(.5).fontSize(11).fillColor("#a32c20").text("DEMONSTRATION TICKET — NOT VALID FOR TRAVEL");
    doc.moveDown().font("Helvetica").fontSize(10).fillColor("#1c2b39");
    doc.text(`PNR ${booking.pnr}   |   Booking #${booking.id}   |   ${booking.booking_status}`);
    doc.text("Booked " + dateTime(booking.booked_at));
    doc.moveDown().font("Helvetica-Bold").text(`${train.number}  ${train.name}`);
    doc.font("Helvetica").text(`${segment.from_name || segment.from || "Origin"} to ${segment.to_name || segment.to || "Destination"}`);
    doc.text("Boarding date " + (train.boarding_date || "Unavailable"));
    doc.text("Scheduled departure " + schedule(train.boarding_date,train.departure_time));
    doc.text("Scheduled arrival " + schedule(train.arrival_date,train.arrival_time));
    doc.moveDown().font("Helvetica-Bold").fontSize(12).text("Passengers");
    for (const passenger of passengers) {
      const allocation = [
        passenger.coach_class ? "Class " + passenger.coach_class : null,
        passenger.coach_number ? "Coach " + passenger.coach_number + " / berth " + passenger.seat_number : null,
        passenger.rac_slot ? "RAC slot " + passenger.rac_slot : null,
        passenger.waitlist_position ? "Queue position " + passenger.waitlist_position : null,
      ].filter(Boolean).join("   |   ");
      doc.moveDown(.5).font("Helvetica-Bold").fontSize(10)
        .text(`${passenger.name} (age ${passenger.age})   |   ${passenger.reservation_status}`);
      if (allocation) doc.font("Helvetica").fontSize(9).text(allocation);
      if (passenger.cancellation) doc.font("Helvetica").fontSize(9)
        .text("Simulated refund " + amount(passenger.cancellation.refund_paise) + " on " + dateTime(passenger.cancellation.cancelled_at));
    }
    doc.moveDown().font("Helvetica-Bold").fontSize(11).text("Simulated fare and refunds");
    doc.font("Helvetica").fontSize(10).text("Original fare " + amount(fare.original_paise));
    doc.text("Active fare " + amount(fare.active_paise));
    doc.text("Cancellation fees " + amount(fare.fee_paise));
    doc.text("Refund recorded " + amount(fare.refund_paise));
    doc.moveDown().fontSize(9).text("Generated " + dateTime(new Date()));
    doc.text("RailwayX is an independent educational project and is not affiliated with Indian Railways or IRCTC.");
    doc.end();
  });
}

module.exports = { renderTicket, ticketFilename };
