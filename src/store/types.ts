export type PropType =
  | "title"
  | "text"
  | "number"
  | "select"
  | "multi_select"
  | "status"
  | "date"
  | "checkbox"
  | "url"
  | "email"
  | "phone"
  | "created_time"
  | "updated_time";

export type Color =
  | "gray"
  | "brown"
  | "orange"
  | "yellow"
  | "green"
  | "blue"
  | "purple"
  | "pink"
  | "red";

export interface SelectOption {
  id: string;
  name: string;
  color: Color;
}

export interface PropDef {
  id: string;
  name: string;
  type: PropType;
  options?: SelectOption[];
  numberFormat?: "plain" | "euro" | "dollar" | "percent";
}

export type FilterOp =
  | "contains"
  | "not_contains"
  | "is"
  | "is_not"
  | "empty"
  | "not_empty"
  | "gt"
  | "lt"
  | "checked"
  | "unchecked"
  | "before"
  | "after";

export interface Filter {
  id: string;
  propId: string;
  op: FilterOp;
  value?: any;
}

export interface Sort {
  propId: string;
  dir: "asc" | "desc";
}

export type ViewType = "table" | "board" | "list" | "gallery" | "calendar";

export interface ViewDef {
  id: string;
  name: string;
  type: ViewType;
  filters: Filter[];
  sorts: Sort[];
  hidden: string[];
  groupBy?: string;
  dateProp?: string;
  widths?: Record<string, number>;
}

export interface DateValue {
  start: string; // YYYY-MM-DD
  end?: string;
  time?: string; // HH:MM (absent = toute la journée)
  endTime?: string; // HH:MM
  repeat?: Repeat;
  until?: string; // YYYY-MM-DD, dernière répétition
  skip?: string[]; // occurrences supprimées
  remind?: number; // minutes avant le début (journée entière : avant 9 h le jour même)
}

export type Repeat = "daily" | "weekdays" | "weekly" | "biweekly" | "monthly" | "yearly";

export interface PageData {
  id: string;
  title: string;
  icon: string;
  cover: string;
  parentId: string | null;
  kind: "page" | "database";
  createdAt: number;
  updatedAt: number;
  order: number;
  favorite: boolean;
  favOrder?: number;
  trashed: boolean;
  trashedAt?: number;
  fullWidth?: boolean;
  smallText?: boolean;
  font?: "sans" | "serif" | "mono";
  locked?: boolean;
  initMarkdown?: string;
  schema?: PropDef[];
  views?: ViewDef[];
  props?: Record<string, any>;
}
