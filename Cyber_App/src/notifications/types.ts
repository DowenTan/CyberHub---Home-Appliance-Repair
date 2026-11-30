export type NotificationItem = {
  id: string; title: string; body: string; time: string; category: string; read: boolean
  createdAt?: string; repairRequestId?: string | null; applianceId?: string | null
}
