import { defineFixture } from "@loom/ui/lib/fixture";
import { QrCode } from "./qr-code.tsx";

export const signInLink = defineFixture({
  width: 240,
  render: () => (
    <QrCode
      value="https://loom.example-tailnet.ts.net/login#Wq3vY0dXo2Rk9nH1tE7aZg"
      label="Sign-in link"
    />
  ),
});
