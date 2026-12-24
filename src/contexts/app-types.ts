export interface CardAction {
  id: string;
  userId: string;
  userName: string;
  actionType: 'create' | 'move' | 'edit' | 'status_change' | 'image_add' | 'image_remove';
  description: string;
  createdAt: string;
}

export interface ChecklistItem {
  id: string;
  title: string;
  completed: boolean;
}

export interface SystemUser {
  id: string;
  fullName: string;
  email: string;
  role: 'ADMIN' | 'USER' | 'GUEST';
  avatarUrl?: string;
  clientLink?: string; // Links a Guest user to a specific Client Name
  kanbanLink?: string; // Links a Guest user to a specific Kanban Board (Employee ID)
  createdAt: string;
}

export interface KanbanCard {
  id: string;
  clientName: string;
  calendarClientId?: string;
  calendarClientName?: string;
  description: string;
  notes?: string;
  images?: string[];
  imageUrl?: string;
  coverImage?: string;
  labels?: string[];
  checklists?: { id: string; title: string; completed: boolean }[];
  comments?: { id: string; text: string; createdAt: string; userId: string; userName: string }[];
  assignedUsers?: SystemUser[];
  column: string;
  timeSpent: number;
  timerRunning: boolean;
  timerStart?: number;
  employeeId: string;
  position_index?: number;
  archivedAt?: string;
  history?: CardAction[];
  // Date fields
  startDate?: string;
  dueDate?: string;
  dueTime?: string;
  recurrence?: string;
  reminder?: string;
  dueDateCompleted?: boolean;
  // AI fields
  aiStatus?: 'analyzing' | 'approved' | 'issues_found' | 'price_mismatch' | 'error' | null;
  aiReport?: any;
  autoAuditEnabled?: boolean;
  source?: 'manual' | 'whatsapp';
  originalMessage?: string;
}

export interface AICorrection {
  id: string;
  kanbanCardId: string;
  status: 'pending' | 'analyzing' | 'completed' | 'error';
  analysisResult?: any;
  issuesFound?: any[];
  correctionsApplied?: any[];
  processingSteps?: { step: string; status: string; timestamp: string }[];
  movedToAlteration: boolean;
  createdAt: string;
  completedAt?: string;
}

export interface KanbanColumnDef {
  id: string;
  employeeId: string;
  columnKey: string;
  title: string;
  color: string;
  position: number;
}

export interface CalendarTask {
  id: string;
  date: string;
  clientName: string;
  contentType?: string;
  description?: string;
  time?: string;
  imageUrl?: string;
  status: string;
  employeeId?: string;
  calendarClientId: string;
  reference_links?: string[];
  content?: string;
  images?: string[];
  comments?: any[];
  image_adjustments?: Record<string, Record<string, any>>;
}

export interface Credential {
  id: string;
  label: string;
  username: string;
  password: string;
  url?: string;
  employeeId: string;
  calendarClientId?: string;
}

export interface Employee {
  id: string;
  name: string;
  role: string;
  avatar: string;
  photoUrl?: string;
  email?: string;
  password?: string;
}

export interface CalendarClient {
  id: string;
  name: string;
  logoUrl?: string;
  email?: string;
  phones?: string[];
  address?: string;
  notes?: string;
  /** @usuario do Instagram (apenas exibição) */
  instagramUsername?: string;
  /** ID da conta Instagram conectada no provedor de postagem (Post for Me) */
  postformeAccountId?: string;
  instagramConnectedAt?: string;
  /** Nome/usuário da página do Facebook vinculada */
  facebookPageName?: string;
  /** ID da conta Facebook conectada no provedor de postagem (Post for Me) */
  postformeFacebookAccountId?: string;
  /** Horário padrão de postagem deste cliente (ex: "20:00") */
  defaultPostTime?: string;
  /** Contrato (nível + serviços mensais) e dados extras do cliente (coluna `contract_data`) */
  contract?: ClientContract;
}

export type ClientLevel = 'ouro' | 'prata' | 'bronze';

export const CONTRACT_SERVICE_KEYS = ['institucionais', 'ofertas', 'videos', 'tv', 'whatsapp'] as const;
export type ContractServiceKey = (typeof CONTRACT_SERVICE_KEYS)[number];

export const CLIENT_INFO_KEYS = [
  'gruposWhatsapp',
  'cartaoLoja',
  'entrega',
  'ecommerce',
  'encomendaPadaria',
  'acougue',
] as const;
export type ClientInfoKey = (typeof CLIENT_INFO_KEYS)[number];

export interface ContractService {
  /** true = tem o serviço, false = não tem, null = não respondido */
  enabled: boolean | null;
  /** Quantidade por mês (apenas quando enabled = true) */
  quantity: number | null;
}

export interface ClientInfoAnswer {
  value: boolean | null;
  obs: string;
}

export interface ClientContract {
  level: ClientLevel | null;
  services: Record<ContractServiceKey, ContractService>;
  info: Record<ClientInfoKey, ClientInfoAnswer>;
  updatedAt?: string;
}

export const DEFAULT_COLUMNS = [
  { columnKey: 'para-producao', title: 'Para Produção', color: 'bg-info', position: 0 },
  { columnKey: 'em-producao', title: 'Em Produção', color: 'bg-warning', position: 1 },
  { columnKey: 'alteracao', title: 'Alteração', color: 'bg-primary', position: 2 },
  { columnKey: 'para-correcao', title: 'Para Correção', color: 'bg-destructive', position: 3 },
  { columnKey: 'correcao-cliente', title: 'Para Aprovação do Cliente', color: 'bg-destructive', position: 4 },
  { columnKey: 'aprovado-programar', title: 'Aprovado e Programar', color: 'bg-success', position: 5 },
  { columnKey: 'postado', title: 'Postado', color: 'bg-success', position: 6 },
] as const;

export const FIXED_COLUMN_KEYS: string[] = DEFAULT_COLUMNS.map((c) => c.columnKey);

export function slugify(text: string) {
  return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}

export interface AppState {
  isAuthenticated: boolean;
  isAuthLoading: boolean;
  loggedUserId: string | null;
  loggedUserName: string | null;
  loggedUserRole: 'ADMIN' | 'USER' | 'GUEST' | null;
  loggedUserClientLink: string | null;
  loggedUserKanbanLink: string | null;
  systemUsers: SystemUser[];
  employees: Employee[];
  kanbanCards: KanbanCard[];
  kanbanColumns: KanbanColumnDef[];
  calendarTasks: CalendarTask[];
  credentials: Credential[];
  calendarClients: CalendarClient[];
  dashboardBanner?: string;
  dashboardLogo?: string;
  loading: boolean;
  login: (email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  register: (name: string, email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  logout: () => void;
  adminDeleteUser: (id: string) => Promise<{ success: boolean; error?: string }>;
  adminUpdateUserRole: (id: string, role: string, clientLink?: string, kanbanLink?: string) => Promise<{ success: boolean; error?: string }>;
  addEmployee: (emp: Omit<Employee, 'id'>) => void;
  updateEmployee: (id: string, updates: Partial<Employee>) => void;
  deleteEmployee: (id: string, deleteData?: boolean) => void;
  addKanbanCard: (card: Omit<KanbanCard, 'id'>) => Promise<string | undefined>;
  updateKanbanCard: (id: string, updates: Partial<KanbanCard>, actionDescription?: string) => void;
  deleteKanbanCard: (id: string) => void;
  moveKanbanCard: (id: string, column: string) => void;
  triggerAICorrection: (cardId: string) => void;
  fixDescriptionWithAI: (cardId: string, mode?: 'keep_sequence' | 'organize' | 'barcode') => Promise<void>;
  customAICommand: (cardId: string, userPrompt: string) => Promise<void>;
  addKanbanColumn: (employeeId: string, title: string, color: string) => void;
  updateKanbanColumn: (id: string, updates: Partial<KanbanColumnDef>) => void;
  deleteKanbanColumn: (id: string) => void;
  getColumnsForEmployee: (employeeId: string) => KanbanColumnDef[];
  addCalendarTask: (task: Omit<CalendarTask, 'id'>) => void;
  updateCalendarTask: (id: string, updates: Partial<CalendarTask>) => void;
  deleteCalendarTask: (id: string) => void;
  addCredential: (cred: Omit<Credential, 'id'>) => void;
  updateCredential: (id: string, updates: Partial<Credential>) => void;
  deleteCredential: (id: string) => void;
  addCalendarClient: (name: string, logoUrl?: string) => void;
  updateCalendarClient: (id: string, updates: Partial<CalendarClient>) => void;
  deleteCalendarClient: (id: string) => void;
  setDashboardBanner: (url: string) => void;
  setDashboardLogo: (url: string) => void;
  fetchAll: () => Promise<void>;
}
