import { m1PortableProjection } from "../fixtures/m1-portable.ts";

process.stdout.write(`${JSON.stringify(m1PortableProjection(), null, 2)}\n`);
