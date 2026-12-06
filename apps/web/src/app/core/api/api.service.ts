import { HttpClient, HttpContext, HttpContextToken } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';
import type {
  ClientDetail,
  FeedbackBody,
  LastSetsResponse,
  LogSetBody,
  WeightsQuery,
  WeightsResponse,
  CoachAttention,
  AnswerCheckinBody,
  CheckinAssignment,
  CheckinAssignmentDetail,
  CheckinAssignmentList,
  CheckinInstance,
  CheckinTemplate,
  CheckinTemplateList,
  CheckinProgress,
  CheckinTrend,
  CreateCheckinAssignmentBody,
  MyCheckins,
  SaveCheckinTemplateBody,
  UpdateCheckinAssignmentBody,
  AuthResponse,
  ChangePasswordBody,
  ClientList,
  ClientProfile,
  CopyDayBody,
  CreateExerciseBody,
  CreateFoodBody,
  CreateMealPlanBody,
  Food,
  FoodList,
  FoodListQuery,
  GoalBody,
  LogFoodBody,
  LogFromPlanBody,
  MealPlan,
  MealPlanList,
  MealTemplate,
  NutritionDay,
  NutritionDayQuery,
  SaveMealPlanBody,
  SaveMealTemplateBody,
  UpdateFoodBody,
  WaterBody,
  CreateSessionsBody,
  RescheduleBody,
  RescheduleRequestBody,
  SessionDetail,
  SessionList,
  SessionListQuery,
  UpdateSessionBody,
  Exercise,
  ExerciseListQuery,
  SaveWorkoutBody,
  UpdateExerciseBody,
  Workout,
  WorkoutListQuery,
  WorkoutSummary,
  CoachClientStatus,
  CoachRequest,
  CoachStatus,
  Invite,
  InvitePreview,
  LoginBody,
  Me,
  Notification,
  PushPublicKey,
  PushSubscribeBody,
  RegisterBody,
  UpdateClientProfileBody,
  UpdateMeBody,
} from '@pf/contracts';

/** Zahtev ne dobija access token i ne pokušava refresh na 401 (auth rute). */
export const SKIP_AUTH = new HttpContextToken<boolean>(() => false);
const noAuth = { context: new HttpContext().set(SKIP_AUTH, true) };

type Ok = { ok: true };
type Items<T> = { items: T[] };

/**
 * Tipiziran klijent za /api. Tipovi dolaze iz @pf/contracts – istih Zod šema koje API validira,
 * pa se promena ugovora odmah vidi kao greška u kompajliranju na obe strane.
 */
@Injectable({ providedIn: 'root' })
export class Api {
  private readonly http = inject(HttpClient);
  private p<T>(o: Observable<T>): Promise<T> {
    return firstValueFrom(o);
  }

  readonly auth = {
    register: (body: RegisterBody) =>
      this.p(this.http.post<AuthResponse>('/api/auth/register', body, noAuth)),
    login: (body: LoginBody) => this.p(this.http.post<AuthResponse>('/api/auth/login', body, noAuth)),
    refresh: () => this.p(this.http.post<AuthResponse>('/api/auth/refresh', {}, noAuth)),
    logout: () => this.p(this.http.post<Ok>('/api/auth/logout', {}, noAuth)),
    forgotPassword: (email: string) =>
      this.p(this.http.post<Ok>('/api/auth/forgot-password', { email }, noAuth)),
    resetPassword: (token: string, password: string) =>
      this.p(this.http.post<Ok>('/api/auth/reset-password', { token, password }, noAuth)),
    changePassword: (body: ChangePasswordBody) =>
      this.p(this.http.post<AuthResponse>('/api/auth/change-password', body)),
  };

  readonly me = {
    get: () => this.p(this.http.get<Me>('/api/me')),
    update: (body: UpdateMeBody) => this.p(this.http.patch<Me>('/api/me', body)),
    clientProfile: () => this.p(this.http.get<ClientProfile>('/api/me/client-profile')),
    updateClientProfile: (body: UpdateClientProfileBody) =>
      this.p(this.http.patch<ClientProfile>('/api/me/client-profile', body)),
    skipOnboarding: () => this.p(this.http.post<Me>('/api/me/client-profile/skip-onboarding', {})),
    endCoaching: () => this.p(this.http.post<Ok>('/api/me/coach/end', {})),
  };

  readonly coach = {
    clients: (status: CoachClientStatus) =>
      this.p(this.http.get<ClientList>('/api/coach/clients', { params: { status } })),
    endClient: (clientId: string) => this.p(this.http.post<Ok>(`/api/coach/clients/${clientId}/end`, {})),
    client: (clientId: string) => this.p(this.http.get<ClientDetail>(`/api/coach/clients/${clientId}`)),
    saveNotes: (clientId: string, notes: string | null) =>
      this.p(this.http.put<Ok>(`/api/coach/clients/${clientId}/notes`, { notes })),
    attention: () => this.p(this.http.get<CoachAttention>('/api/coach/attention')),
    invites: () => this.p(this.http.get<Items<Invite>>('/api/coach/invites')),
    createInvite: (forName?: string) =>
      this.p(this.http.post<Invite>('/api/coach/invites', forName ? { forName } : {})),
    revokeInvite: (id: string) => this.p(this.http.delete<Invite>(`/api/coach/invites/${id}`)),
  };

  readonly invites = {
    preview: (code: string) =>
      this.p(this.http.get<InvitePreview>(`/api/invites/${encodeURIComponent(code)}`, noAuth)),
    accept: (code: string) =>
      this.p(this.http.post<Me>(`/api/invites/${encodeURIComponent(code)}/accept`, {})),
  };

  readonly admin = {
    coachRequests: (status: CoachStatus) =>
      this.p(this.http.get<Items<CoachRequest>>('/api/admin/coach-requests', { params: { status } })),
    approve: (userId: string) =>
      this.p(this.http.post<CoachRequest>(`/api/admin/coach-requests/${userId}/approve`, {})),
    reject: (userId: string, reason?: string) =>
      this.p(
        this.http.post<CoachRequest>(`/api/admin/coach-requests/${userId}/reject`, reason ? { reason } : {}),
      ),
  };

  readonly notifications = {
    list: (before?: string) =>
      this.p(
        this.http.get<{ items: Notification[]; unread: number }>('/api/notifications', {
          params: before ? { before } : {},
        }),
      ),
    read: (id: string) => this.p(this.http.post<Ok>(`/api/notifications/${id}/read`, {})),
    readAll: () => this.p(this.http.post<Ok>('/api/notifications/read-all', {})),
  };

  readonly push = {
    publicKey: () => this.p(this.http.get<PushPublicKey>('/api/push/public-key', noAuth)),
    subscribe: (body: PushSubscribeBody) => this.p(this.http.post<Ok>('/api/push/subscriptions', body)),
    unsubscribe: (endpoint: string) =>
      this.p(this.http.post<Ok>('/api/push/subscriptions/remove', { endpoint })),
  };

  readonly sessions = new SessionsApi(this.http, (o) => this.p(o));
  readonly nutrition = new NutritionApi(this.http, (o) => this.p(o));
  readonly checkins = new CheckinsApi(this.http, (o) => this.p(o));

  readonly exercises = {
    list: (q: ExerciseListQuery = {}) =>
      this.p(this.http.get<Items<Exercise>>('/api/exercises', { params: clean(q) })),
    get: (id: string) => this.p(this.http.get<Exercise>(`/api/exercises/${id}`)),
    create: (body: CreateExerciseBody) => this.p(this.http.post<Exercise>('/api/exercises', body)),
    update: (id: string, body: UpdateExerciseBody) =>
      this.p(this.http.patch<Exercise>(`/api/exercises/${id}`, body)),
    archive: (id: string, archived: boolean) =>
      this.p(this.http.post<Exercise>(`/api/exercises/${id}/${archived ? 'archive' : 'unarchive'}`, {})),
    copy: (id: string) => this.p(this.http.post<Exercise>(`/api/exercises/${id}/copy`, {})),
  };

  readonly workouts = {
    list: (q: WorkoutListQuery = {}) =>
      this.p(this.http.get<Items<WorkoutSummary>>('/api/workouts', { params: clean(q) })),
    get: (id: string) => this.p(this.http.get<Workout>(`/api/workouts/${id}`)),
    create: (body: SaveWorkoutBody) => this.p(this.http.post<Workout>('/api/workouts', body)),
    save: (id: string, body: SaveWorkoutBody) => this.p(this.http.put<Workout>(`/api/workouts/${id}`, body)),
    duplicate: (id: string, name: string) =>
      this.p(this.http.post<Workout>(`/api/workouts/${id}/duplicate`, { name })),
    archive: (id: string, archived: boolean) =>
      this.p(this.http.post<Ok>(`/api/workouts/${id}/${archived ? 'archive' : 'unarchive'}`, {})),
    delete: (id: string) => this.p(this.http.delete<Ok>(`/api/workouts/${id}`)),
  };
}

/** Sesije (Faza 3) – odvojeno zbog veličine; koristi se kao `api.sessions`. */
export class SessionsApi {
  constructor(
    private readonly http: HttpClient,
    private readonly p: <T>(o: Observable<T>) => Promise<T>,
  ) {}
  private url = (id: string, path = '') => `/api/sessions/${id}${path}`;

  list = (q: SessionListQuery) => this.p(this.http.get<SessionList>('/api/sessions', { params: clean(q) }));
  get = (id: string) => this.p(this.http.get<SessionDetail>(this.url(id)));
  create = (body: CreateSessionsBody) => this.p(this.http.post<SessionList>('/api/sessions', body));
  update = (id: string, body: UpdateSessionBody) =>
    this.p(this.http.patch<SessionDetail>(this.url(id), body));
  complete = (id: string) => this.p(this.http.post<SessionDetail>(this.url(id, '/complete'), {}));
  cancel = (id: string, reason?: string) =>
    this.p(this.http.post<SessionDetail>(this.url(id, '/cancel'), reason ? { reason } : {}));
  missed = (id: string) => this.p(this.http.post<SessionDetail>(this.url(id, '/missed'), {}));
  reschedule = (id: string, body: RescheduleBody) =>
    this.p(this.http.post<SessionDetail>(this.url(id, '/reschedule'), body));
  requestReschedule = (id: string, body: RescheduleRequestBody) =>
    this.p(this.http.post<SessionDetail>(this.url(id, '/reschedule-requests'), body));
  respond = (id: string, requestId: string, decision: 'accept' | 'reject' | 'withdraw') =>
    this.p(this.http.post<SessionDetail>(this.url(id, `/reschedule-requests/${requestId}/${decision}`), {}));
  check = (id: string, key: string, checked: boolean) =>
    this.p(this.http.put<Ok>(this.url(id, `/checks/${encodeURIComponent(key)}`), { checked }));
  weights = (q: WeightsQuery) =>
    this.p(this.http.get<WeightsResponse>('/api/sessions/weights', { params: clean(q) }));
  lastSets = (clientId: string, exerciseIds: string[]) =>
    this.p(
      this.http.get<LastSetsResponse>('/api/sessions/last-sets', {
        params: { clientId, exerciseIds: exerciseIds.join(',') },
      }),
    );
  logSet = (id: string, body: LogSetBody) =>
    this.p(this.http.put<SessionDetail>(this.url(id, '/sets'), body));
  feedback = (id: string, body: FeedbackBody) =>
    this.p(this.http.put<SessionDetail>(this.url(id, '/feedback'), body));
  comment = (id: string, body: string) =>
    this.p(this.http.post<SessionDetail>(this.url(id, '/comments'), { body }));
  editComment = (id: string, commentId: string, body: string) =>
    this.p(this.http.patch<SessionDetail>(this.url(id, `/comments/${commentId}`), { body }));
  deleteComment = (id: string, commentId: string) =>
    this.p(this.http.delete<SessionDetail>(this.url(id, `/comments/${commentId}`)));
  saveAsTemplate = (id: string, name: string) =>
    this.p(this.http.post<{ id: string; name: string }>(this.url(id, '/save-as-template'), { name }));
}

/** Ishrana (Faza 4) – `api.nutrition`. */
export class NutritionApi {
  constructor(
    private readonly http: HttpClient,
    private readonly p: <T>(o: Observable<T>) => Promise<T>,
  ) {}

  foods = (q: FoodListQuery = {}) => this.p(this.http.get<FoodList>('/api/foods', { params: clean(q) }));
  food = (id: string) => this.p(this.http.get<Food>(`/api/foods/${id}`));
  createFood = (body: CreateFoodBody) => this.p(this.http.post<Food>('/api/foods', body));
  updateFood = (id: string, body: UpdateFoodBody) => this.p(this.http.patch<Food>(`/api/foods/${id}`, body));
  archiveFood = (id: string) => this.p(this.http.post<Food>(`/api/foods/${id}/archive`, {}));
  adoptFood = (id: string) => this.p(this.http.post<Food>(`/api/foods/${id}/adopt`, {}));

  plans = (clientId?: string) =>
    this.p(this.http.get<MealPlanList>('/api/meal-plans', { params: clean({ clientId }) }));
  plan = (id: string) => this.p(this.http.get<MealPlan>(`/api/meal-plans/${id}`));
  createPlan = (body: CreateMealPlanBody) => this.p(this.http.post<MealPlan>('/api/meal-plans', body));
  savePlan = (id: string, body: SaveMealPlanBody) =>
    this.p(this.http.put<MealPlan>(`/api/meal-plans/${id}`, body));
  setPlanStatus = (id: string, action: 'activate' | 'archive') =>
    this.p(this.http.post<MealPlan>(`/api/meal-plans/${id}/${action}`, {}));
  deletePlan = (id: string) => this.p(this.http.delete<Ok>(`/api/meal-plans/${id}`));
  commentPlan = (id: string, body: string) =>
    this.p(this.http.post<MealPlan>(`/api/meal-plans/${id}/comments`, { body }));
  deletePlanComment = (id: string, commentId: string) =>
    this.p(this.http.delete<MealPlan>(`/api/meal-plans/${id}/comments/${commentId}`));

  templates = () => this.p(this.http.get<{ items: MealTemplate[] }>('/api/meal-templates'));
  createTemplate = (body: SaveMealTemplateBody) =>
    this.p(this.http.post<MealTemplate>('/api/meal-templates', body));
  deleteTemplate = (id: string) => this.p(this.http.delete<Ok>(`/api/meal-templates/${id}`));

  day = (q: NutritionDayQuery) =>
    this.p(this.http.get<NutritionDay>('/api/nutrition/day', { params: clean(q) }));
  log = (body: LogFoodBody) => this.p(this.http.post<NutritionDay>('/api/nutrition/log', body));
  logFromPlan = (body: LogFromPlanBody) =>
    this.p(this.http.post<NutritionDay>('/api/nutrition/log/from-plan', body));
  updateEntry = (id: string, amount: number) =>
    this.p(this.http.patch<NutritionDay>(`/api/nutrition/log/${id}`, { amount }));
  deleteEntry = (id: string) => this.p(this.http.delete<NutritionDay>(`/api/nutrition/log/${id}`));
  copyDay = (body: CopyDayBody) => this.p(this.http.post<NutritionDay>('/api/nutrition/log/copy-day', body));
  water = (body: WaterBody) => this.p(this.http.put<Ok>('/api/nutrition/water', body));
  goal = (body: GoalBody) => this.p(this.http.put<Ok>('/api/nutrition/goal', body));
  reminder = (time: string | null) => this.p(this.http.put<Ok>('/api/nutrition/reminder', { time }));
}

export class CheckinsApi {
  constructor(
    private readonly http: HttpClient,
    private readonly p: <T>(o: Observable<T>) => Promise<T>,
  ) {}

  templates = () => this.p(this.http.get<CheckinTemplateList>('/api/checkin-templates'));
  createTemplate = (body: SaveCheckinTemplateBody) =>
    this.p(this.http.post<CheckinTemplate>('/api/checkin-templates', body));
  saveTemplate = (id: string, body: SaveCheckinTemplateBody) =>
    this.p(this.http.put<CheckinTemplate>(`/api/checkin-templates/${id}`, body));
  deleteTemplate = (id: string) => this.p(this.http.delete<Ok>(`/api/checkin-templates/${id}`));

  assignments = (clientId?: string) =>
    this.p(
      this.http.get<CheckinAssignmentList>('/api/checkins/assignments', { params: clean({ clientId }) }),
    );
  assignment = (id: string) =>
    this.p(this.http.get<CheckinAssignmentDetail>(`/api/checkins/assignments/${id}`));
  assign = (body: CreateCheckinAssignmentBody) =>
    this.p(this.http.post<CheckinAssignment>('/api/checkins/assignments', body));
  update = (id: string, body: UpdateCheckinAssignmentBody) =>
    this.p(this.http.patch<CheckinAssignment>(`/api/checkins/assignments/${id}`, body));
  transition = (id: string, action: 'pause' | 'resume' | 'end') =>
    this.p(this.http.post<CheckinAssignment>(`/api/checkins/assignments/${id}/${action}`, {}));
  trend = (id: string) => this.p(this.http.get<CheckinTrend>(`/api/checkins/assignments/${id}/trend`));
  progress = (id: string) =>
    this.p(this.http.get<CheckinProgress>(`/api/checkins/assignments/${id}/progress`));

  my = () => this.p(this.http.get<MyCheckins>('/api/checkins/my'));
  reminder = (time: string | null) => this.p(this.http.put<Ok>('/api/checkins/reminder', { time }));
  instance = (id: string) => this.p(this.http.get<CheckinInstance>(`/api/checkins/instances/${id}`));
  answer = (id: string, body: AnswerCheckinBody) =>
    this.p(this.http.put<CheckinInstance>(`/api/checkins/instances/${id}/answers`, body));
  comment = (id: string, body: string) =>
    this.p(this.http.post<CheckinInstance>(`/api/checkins/instances/${id}/comments`, { body }));
  deleteComment = (id: string, commentId: string) =>
    this.p(this.http.delete<CheckinInstance>(`/api/checkins/instances/${id}/comments/${commentId}`));
}

/** Query parametri bez praznih vrednosti. */
function clean(q: object): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== null && v !== '') out[k] = String(v);
  return out;
}
