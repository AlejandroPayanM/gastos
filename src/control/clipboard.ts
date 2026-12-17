import * as Clipboard from 'expo-clipboard';
import { Platform } from 'react-native';

/**
 * Copia el texto y dice la verdad: `true` solo si de verdad quedó en el portapapeles.
 *
 * En la web, `expo-clipboard` cae a un método antiguo y da la copia por buena aunque falle, así que ahí se
 * intenta primero el portapapeles moderno y luego el antiguo, revisando lo que responde cada uno.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  if (Platform.OS !== 'web') {
    try {
      return (await Clipboard.setStringAsync(text)) !== false;
    } catch {
      return false;
    }
  }
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // sin permiso o sin conexión segura: se prueba el método antiguo
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
