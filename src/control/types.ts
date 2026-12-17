/**
 * Control de quincenas: un plan hecho a mano, por quincena, en forma de lista
 * (saldo o recibo, lo que se va a pagar, lo que resta, el gasto diario y lo que sobra).
 * Vive dentro de `DB.control`, así que se guarda y se sincroniza igual que lo demás.
 */

export type ControlTipo = 'gasto' | 'ahorro' | 'ingreso';

/**
 * Cuándo se repite un fijo:
 * - pago: cada día de pago (los de Ajustes)
 * - dias: ciertos días del mes
 * - cada: cada N días desde una primera fecha
 * - anual: una vez al año
 * - unica: una sola vez
 */
export type ControlFrec = 'pago' | 'dias' | 'cada' | 'anual' | 'unica';

export interface ControlSettings {
  /** Lo que gastas al día en lo cotidiano (comida, transporte, antojos…) */
  diario: number;
  /** Lo que te pagan por quincena: valor inicial de cada quincena nueva */
  recibo: number;
  /** Días del mes en que cobras, p. ej. [15, 30] */
  diasPago: number[];
  /** 'viernes' = si tu día de pago cae en fin de semana, cobras el viernes anterior */
  finSemana: 'viernes' | 'ninguno';
  /** Lo que sobra de una quincena pasa a la siguiente */
  arrastrar: boolean;
}

/** Fijo o pago programado: de aquí salen los movimientos de cada quincena nueva. */
export interface ControlFijo {
  id: string;
  nombre: string;
  monto: number;
  tipo: ControlTipo;
  activo: boolean;
  frec: ControlFrec;
  /** frec = 'dias': días del mes */
  dias?: number[];
  /** frec = 'cada': cada cuántos días y desde qué fecha (YYYY-MM-DD) */
  cada?: number;
  ancla?: string;
  /** frec = 'anual' o 'unica' (YYYY-MM-DD) */
  fecha?: string;
  /** Límites opcionales (YYYY-MM-DD) */
  desde?: string;
  hasta?: string;
}

/** Un movimiento de la lista de una quincena. */
export interface ControlItem {
  id: string;
  /** YYYY-MM-DD */
  fecha: string;
  nombre: string;
  monto: number;
  tipo: ControlTipo;
  /** Si viene de un fijo */
  fijoId?: string;
  /** Marcado como pagado (o recibido / apartado) */
  pagado: boolean;
  /** "Ya apartado": se muestra pero no se resta otra vez */
  noRestar?: boolean;
}

export interface ControlBloque {
  /** `b` + fecha de inicio, p. ej. b2026-12-16 */
  id: string;
  inicio: string;
  fin: string;
  /** saldo: empiezas con lo que ya tienes en la cuenta. recibo: empiezas con lo que te pagan. */
  tipoBase: 'saldo' | 'recibo';
  base: number;
  /** Solo una marca para que no se te pase cobrar */
  recibido: boolean;
  /** Diario de esta quincena (null = el de Ajustes) */
  tasa: number | null;
  /** Lo que de verdad gastaste al día, ya cerrada la quincena (null = sin capturar) */
  gastado: number | null;
  items: ControlItem[];
}

export interface ControlData {
  settings: ControlSettings;
  fijos: ControlFijo[];
  bloques: ControlBloque[];
}

/** Números de una quincena, ya calculados. Los montos van en pesos. */
export interface BloqueCalc {
  id: string;
  inicio: string;
  fin: string;
  dias: number;
  tipoBase: 'saldo' | 'recibo';
  base: number;
  ingresos: number;
  fijos: number;
  extras: number;
  ahorro: number;
  /** Lo "ya apartado": se muestra pero no resta */
  info: number;
  resta: number;
  tasa: number;
  plan: number;
  real: boolean;
  usado: number;
  sobra: number;
  previo: number;
  acum: number;
  pagado: number;
  porPagar: number;
  porRecibir: number;
  /** La quincena ya terminó y se puede capturar lo realmente gastado */
  cerrable: boolean;
  /** Acumulado en centavos, para encadenar con la siguiente */
  _acum: number;
}
