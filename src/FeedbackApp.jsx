import { useEffect } from "react";
import { readSession } from "./session";

export default function FeedbackApp() {
  useEffect(() => {
    const session = readSession();
    const client = session?.role === "client" && session.bookingId && session.gate;
    window.location.replace(client ? "/akun/ulasan" : "/masuk");
  }, []);

  return null;
}
