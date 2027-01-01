import { relations } from 'drizzle-orm';
import { integer, pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const savedLists = pgTable('saved_lists', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id)
    .notNull(),
  name: text('name').notNull(),
  fileExtension: text('file_extension').notNull(),
  channelCount: integer('channel_count').notNull().default(0),
  satelliteCount: integer('satellite_count').notNull().default(0),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const usersRelations = relations(users, ({ many }) => ({
  savedLists: many(savedLists),
}));

export const savedListsRelations = relations(savedLists, ({ one }) => ({
  owner: one(users, {
    fields: [savedLists.userId],
    references: [users.id],
  }),
}));
