import { z } from 'zod';
import { pageQuerySchema } from '../../common/http/pagination.js';
import { activityTypeSchema, latLngSchema, latSchema, lngSchema, uuidSchema } from '../../common/http/schemas.js';

const checkpointSchema = z.object({
  name: z.string().trim().min(1).max(80),
  coord: latLngSchema,
  plannedStopMin: z.number().int().min(0).max(600).optional(),
});

const base = {
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(1000),
  activityType: activityTypeSchema,
  visibility: z.enum(['public', 'private']),
  startName: z.string().trim().min(1).max(120),
  startCoord: latLngSchema,
  destinationName: z.string().trim().min(1).max(120),
  destinationCoord: latLngSchema,
  scheduledAt: z.iso.datetime({ offset: true }),
  participantLimit: z.number().int().min(2).max(100),
  checkpoints: z.array(checkpointSchema).max(20),
  coverMediaId: uuidSchema.nullable(),
  /** Metres from the main group at which a rider counts as separated. */
  separationThresholdM: z.number().int().min(200).max(20000),
};

export const createGroupSchema = z.object({
  name: base.name,
  description: base.description.default(''),
  activityType: base.activityType,
  visibility: base.visibility.default('private'),
  startName: base.startName,
  startCoord: base.startCoord,
  destinationName: base.destinationName,
  destinationCoord: base.destinationCoord,
  scheduledAt: base.scheduledAt,
  participantLimit: base.participantLimit.default(20),
  checkpoints: base.checkpoints.default([]),
  coverMediaId: base.coverMediaId.optional(),
  separationThresholdM: base.separationThresholdM.optional(),
  vehicle: z.string().trim().max(80).optional(),
  inviteUserIds: z.array(uuidSchema).max(50).optional(),
});
export type CreateGroupInput = z.infer<typeof createGroupSchema>;

export const updateGroupSchema = z.object(base).partial();
export type UpdateGroupInput = z.infer<typeof updateGroupSchema>;

export const listGroupsSchema = pageQuerySchema.extend({
  /** `mine`: rides you joined or asked to join. `invites`: rides you are invited to. `discover`: public rides you are not in. */
  scope: z.enum(['mine', 'invites', 'discover']).default('mine'),
  status: z.enum(['upcoming', 'live', 'completed', 'cancelled']).optional(),
});
export type ListGroupsQuery = z.infer<typeof listGroupsSchema>;

export const inviteSchema = z.object({ userIds: z.array(uuidSchema).min(1).max(50) });
export const inviteCodeSchema = z.string().trim().min(4).max(16);
export const joinByCodeSchema = z.object({ code: inviteCodeSchema, vehicle: z.string().trim().max(80).optional() });
export const joinRequestSchema = z.object({ message: z.string().trim().max(300).optional(), vehicle: z.string().trim().max(80).optional() });
export const acceptInviteSchema = z.object({ vehicle: z.string().trim().max(80).optional() });
export const myMembershipSchema = z.object({ vehicle: z.string().trim().max(80).nullable() });

/** One real GPS fix from the device. Optional readings are omitted when the device did not provide them. */
export const locationSchema = z.object({
  latitude: latSchema,
  longitude: lngSchema,
  speedMps: z.number().min(0).max(150).optional(),
  headingDeg: z.number().min(0).max(360).optional(),
  accuracyM: z.number().min(0).max(10000).optional(),
  batteryPct: z.number().int().min(0).max(100).optional(),
  /** When the device took the fix. Defaults to the time the server received it. */
  recordedAt: z.iso.datetime({ offset: true }).optional(),
});
export type LocationInput = z.infer<typeof locationSchema>;
export const socketLocationSchema = locationSchema.extend({ groupId: uuidSchema });
export const socketGroupSchema = z.object({ groupId: uuidSchema });

export const raiseEmergencySchema = z.object({
  type: z.enum(['accident', 'medical', 'breakdown', 'puncture', 'mechanical', 'other']),
  note: z.string().trim().max(500).optional(),
  /** Where the rider is. Only sent when the rider chooses to include it. */
  coord: latLngSchema.optional(),
});
export type RaiseEmergencyInput = z.infer<typeof raiseEmergencySchema>;
export const updateEmergencySchema = z.object({ status: z.enum(['resolved', 'cancelled']) });
