/** What a client says of itself in the owner's Realtime channel while it is there. */
export interface Present {
  /** The web app: its kind and its device's id, `pwa:<id>`. */
  device?: string;
  /** The server, for the apps that listen on `GET /api/v1/live`: their devices' ids. */
  devices?: string[];
}

/** The ids of the devices it speaks for, which are also their stars in the sky. */
export const presentDevices = ({ device, devices }: Present): string[] =>
  devices ?? (device ? [device.slice(device.indexOf(":") + 1)] : []);
