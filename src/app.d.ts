import type { Principal } from '$lib/server/auth';

declare global {
  namespace App {
    interface Locals { p: Principal }
    interface Error { message: string }
  }
}

export {};
