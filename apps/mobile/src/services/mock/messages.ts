import type { Conversation, Message, MessageAttachment } from '../../types/models';
import { activityById } from './activities';
import { toPreview } from './activityBuilder';
import { groupById, toGroupPreview } from './groups';
import { postById } from './posts';
import { ME_ID, minutesAgo, scene, summary } from './users';

let n = 0;
const msg = (
  conversationId: string,
  senderId: string,
  minsAgo: number,
  text?: string,
  extra: Partial<Message> = {},
): Message => ({
  id: `msg${++n}`,
  conversationId,
  senderId,
  createdAt: minutesAgo(minsAgo),
  text,
  status: 'read',
  ...extra,
});

const postAttachment = (postId: string): MessageAttachment => {
  const p = postById(postId)!;
  return { kind: 'post', postId, author: p.author, caption: p.caption, media: p.media[0] };
};
const activityAttachment = (id: string): MessageAttachment => ({ kind: 'activity', activity: toPreview(activityById(id)!) });
const groupAttachment = (id: string): MessageAttachment => ({ kind: 'group', group: toGroupPreview(groupById(id)!) });

export const MESSAGES: Message[] = [
  // Ride chat — live ECR group
  msg('c_g1', 'u7', 62, undefined, { system: true, text: 'Ishaan started the group ride' }),
  msg('c_g1', 'u7', 60, 'Morning all. Fuel up before Thiruvanmiyur signal, we leave 6 sharp.'),
  msg('c_g1', 'u2', 58, 'At the meeting point. Two bikes here already.'),
  msg('c_g1', ME_ID, 55, 'Five minutes out.'),
  msg('c_g1', 'u10', 50, 'First time riding with you all. Excited!'),
  msg('c_g1', 'u7', 41, 'Formation: I lead, Kabir sweeps. Regroup at Muttukadu bridge.'),
  msg('c_g1', 'u9', 22, undefined, { attachment: { kind: 'image', media: scene('coast', 701) } }),
  msg('c_g1', 'u9', 21, 'Stopped for one photo, catching up now.'),
  msg('c_g1', 'u2', 9, 'Arjun, I can see you on the map. No rush, we will wait at Kovalam.', { status: 'delivered' }),

  // Direct — Ishaan
  msg('c_u7', 'u7', 1500, 'Bro that Kodai ride summary is unreal. Five stops tracked automatically?'),
  msg('c_u7', ME_ID, 1490, 'Yes! It caught every one. Only the viewpoint I added manually.'),
  msg('c_u7', ME_ID, 1489, undefined, { attachment: activityAttachment('a_chennai_kodai') }),
  msg('c_u7', 'u7', 1480, 'Sharing this with the group. We should do it together next month.'),
  msg('c_u7', 'u7', 95, 'You riding with us this morning?'),
  msg('c_u7', ME_ID, 90, 'Obviously. See you at 6.'),

  // Direct — Meera
  msg('c_u1', ME_ID, 4300, 'Loved the Munnar film. Which rain liners do you use?'),
  msg('c_u1', 'u1', 4200, 'Thank you! Just basic over-pants and a good pair of waterproof gloves. Gloves matter more than you think.'),
  msg('c_u1', 'u1', 4190, undefined, { attachment: postAttachment('p11') }),
  msg('c_u1', ME_ID, 4100, 'Perfect, this is exactly what I needed.'),

  // Group — Chennai Coast Riders
  msg('c_ccr', 'u2', 2900, 'Next month: Kodai Weekend Climb. Aarav is organising.'),
  msg('c_ccr', 'u2', 2890, undefined, { attachment: groupAttachment('g2') }),
  msg('c_ccr', 'u9', 2800, 'In. I will ride up from Coimbatore and meet you at Batlagundu.'),
  msg('c_ccr', 'u4', 2700, 'Cyclists are jealous. Have fun.'),
  msg('c_ccr', ME_ID, 2600, 'Route and stops are on the group page. Requests open till Thursday.'),
  msg('c_ccr', 'u7', 310, 'Who has a spare visor? Mine cracked.'),
  msg('c_ccr', 'u2', 300, 'I have one. Bringing it Sunday.', { status: 'delivered' }),

  // Ride chat — Kodai
  msg('c_g2', ME_ID, 3000, undefined, { system: true, text: 'Aarav created the group' }),
  msg('c_g2', ME_ID, 2990, 'Welcome! Plan: 5 AM start from Chennai, breakfast at Tindivanam.'),
  msg('c_g2', 'u2', 2950, 'I will bring the first-aid kit and a puncture kit.'),
  msg('c_g2', 'u7', 2900, 'Booked. Sweep rider reporting for duty.'),
  msg('c_g2', 'u9', 600, 'Weather looks clear for the weekend.'),

  // Ride chat — Pondy (completed)
  msg('c_g3', 'u2', 20100, 'Great ride everyone. Summary and photos are up.'),
  msg('c_g3', 'u9', 20050, 'Sorry again for the wrong turn at Kalpakkam!'),
  msg('c_g3', ME_ID, 20000, 'The separation alert worked perfectly though.'),

  // Direct — Rohan
  msg('c_u4', 'u4', 800, 'Recovery spin tomorrow? 30 km, flat, slow.'),
  msg('c_u4', ME_ID, 790, 'Yes. 6 AM Besant Nagar?'),
  msg('c_u4', 'u4', 785, 'Done.', { status: 'delivered' }),

  // Direct — Ananya
  msg('c_u3', ME_ID, 6000, 'Any advice for a first half marathon?'),
  msg('c_u3', 'u3', 5900, 'Run the first 10K slower than you want to. Then race the rest.'),

  // Requests
  msg('c_req1', 'u10', 180, 'Hey! Saw your Kodai route. Could I use your stop list for my next video? Will credit you.'),
  msg('c_req2', 'u6', 520, 'Is the ghat road okay for a car with low clearance?'),
  msg('c_req3', 'u11', 1300, 'Join us for Nandi Dawn Patrol if you are ever in Bengaluru.'),
  msg('c_req3', 'u11', 1299, undefined, { attachment: groupAttachment('g4') }),
];

const last = (id: string): Message => {
  const list = MESSAGES.filter((m) => m.conversationId === id);
  return list[list.length - 1];
};

const me = summary(ME_ID);

export const CONVERSATIONS: Conversation[] = [
  {
    id: 'c_g1',
    kind: 'ride',
    title: 'Sunday ECR Breakfast Run',
    groupId: 'g1',
    participants: ['u7', ME_ID, 'u2', 'u9', 'u10', 'u1'].map(summary),
    lastMessage: last('c_g1'),
    unreadCount: 2,
  },
  { id: 'c_u7', kind: 'direct', participants: [me, summary('u7')], lastMessage: last('c_u7'), unreadCount: 0 },
  {
    id: 'c_ccr',
    kind: 'group',
    title: 'Chennai Coast Riders',
    participants: ['u2', ME_ID, 'u7', 'u9', 'u4'].map(summary),
    lastMessage: last('c_ccr'),
    unreadCount: 2,
  },
  { id: 'c_u4', kind: 'direct', participants: [me, summary('u4')], lastMessage: last('c_u4'), unreadCount: 1 },
  {
    id: 'c_g2',
    kind: 'ride',
    title: 'Kodai Weekend Climb',
    groupId: 'g2',
    participants: [ME_ID, 'u2', 'u7', 'u9'].map(summary),
    lastMessage: last('c_g2'),
    unreadCount: 0,
  },
  { id: 'c_u1', kind: 'direct', participants: [me, summary('u1')], lastMessage: last('c_u1'), unreadCount: 0 },
  { id: 'c_u3', kind: 'direct', participants: [me, summary('u3')], lastMessage: last('c_u3'), unreadCount: 0 },
  {
    id: 'c_g3',
    kind: 'ride',
    title: 'Pondy Coast Cruise',
    groupId: 'g3',
    participants: ['u2', ME_ID, 'u7', 'u9', 'u4'].map(summary),
    lastMessage: last('c_g3'),
    unreadCount: 0,
    muted: true,
  },
  { id: 'c_req1', kind: 'direct', participants: [me, summary('u10')], lastMessage: last('c_req1'), unreadCount: 1, isRequest: true },
  { id: 'c_req2', kind: 'direct', participants: [me, summary('u6')], lastMessage: last('c_req2'), unreadCount: 1, isRequest: true },
  { id: 'c_req3', kind: 'direct', participants: [me, summary('u11')], lastMessage: last('c_req3'), unreadCount: 2, isRequest: true },
];
