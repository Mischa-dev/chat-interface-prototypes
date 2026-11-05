import { uid } from './util';
export interface Toast { id: string; text: string; action?: { label: string; run: () => void } }
class Toasts {
  list = $state<Toast[]>([]);
  push(text: string, action?: Toast['action'], ms = 3200) {
    const t = { id: uid('t'), text, action };
    this.list.push(t);
    if (this.list.length > 3) this.list.shift();
    setTimeout(() => this.dismiss(t.id), ms);
  }
  dismiss(id: string) { this.list = this.list.filter((t) => t.id !== id); }
}
export const toasts = new Toasts();
export const toast = (text: string, action?: Toast['action']) => toasts.push(text, action);
