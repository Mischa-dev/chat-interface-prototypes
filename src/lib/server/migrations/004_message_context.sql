-- Per-turn context data (e.g. relevant memories) gathered when a reply starts, saved on the user
-- message so every later replay of the conversation is byte-identical (see server/context.ts).
alter table messages add column context text;
