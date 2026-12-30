"""«Чати»: conversations with clients, internal rooms, the bell; only new tables, and a file may come from a client

Revision ID: d5e9b3c27f48
Revises: b4e8d2a61f35
Create Date: 2026-12-30 02:23:39.997650

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = 'd5e9b3c27f48'
down_revision: Union[str, None] = 'b4e8d2a61f35'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('chat_rooms',
    sa.Column('id', sa.String(length=36), nullable=False),
    sa.Column('kind', sa.String(length=8), nullable=False),
    sa.Column('title', sa.String(length=100), nullable=False),
    sa.Column('memberIds', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updatedAt', sa.DateTime(timezone=True), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_table('chat_reads',
    sa.Column('userId', sa.UUID(), nullable=False),
    sa.Column('room', sa.String(length=64), nullable=False),
    sa.Column('at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['userId'], ['users.id'], ),
    sa.PrimaryKeyConstraint('userId', 'room')
    )
    op.create_table('chat_room_messages',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('roomId', sa.String(length=36), nullable=False),
    sa.Column('authorId', sa.UUID(), nullable=False),
    sa.Column('author', sa.String(), nullable=False),
    sa.Column('role', sa.String(length=32), nullable=False),
    sa.Column('text', sa.Text(), nullable=False),
    sa.Column('file', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column('at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['authorId'], ['users.id'], ),
    sa.ForeignKeyConstraint(['roomId'], ['chat_rooms.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index('ix_chat_room_messages_room', 'chat_room_messages', ['roomId', 'at'], unique=False)
    op.create_table('notifications',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('userId', sa.UUID(), nullable=False),
    sa.Column('type', sa.String(length=16), nullable=False),
    sa.Column('key', sa.String(length=100), nullable=True),
    sa.Column('actor', sa.String(), nullable=False),
    sa.Column('title', sa.String(), nullable=False),
    sa.Column('text', sa.Text(), nullable=False),
    sa.Column('link', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('read', sa.Boolean(), nullable=False),
    sa.ForeignKeyConstraint(['userId'], ['users.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('userId', 'key')
    )
    op.create_index('ix_notifications_user', 'notifications', ['userId', 'at'], unique=False)
    op.create_table('chats',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('contactId', sa.UUID(), nullable=True),
    sa.Column('orderNumber', sa.String(length=16), nullable=True),
    sa.Column('assigneeId', sa.UUID(), nullable=True),
    sa.Column('lastAt', sa.DateTime(timezone=True), nullable=True),
    sa.Column('waitingSince', sa.DateTime(timezone=True), nullable=True),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updatedAt', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['assigneeId'], ['users.id'], ),
    sa.ForeignKeyConstraint(['contactId'], ['contacts.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('contactId')
    )
    op.create_index(op.f('ix_chats_lastAt'), 'chats', ['lastAt'], unique=False)
    op.create_index(op.f('ix_chats_waitingSince'), 'chats', ['waitingSince'], unique=False)
    op.create_table('chat_identities',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('chatId', sa.UUID(), nullable=False),
    sa.Column('channel', sa.String(length=16), nullable=False),
    sa.Column('externalId', sa.String(length=320), nullable=False),
    sa.Column('address', sa.String(length=320), nullable=False),
    sa.Column('name', sa.String(length=200), nullable=False),
    sa.Column('lastInAt', sa.DateTime(timezone=True), nullable=True),
    sa.Column('thread', postgresql.JSON(astext_type=sa.Text()), nullable=False),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['chatId'], ['chats.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('channel', 'externalId')
    )
    op.create_index(op.f('ix_chat_identities_chatId'), 'chat_identities', ['chatId'], unique=False)
    op.create_table('chat_messages',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('chatId', sa.UUID(), nullable=False),
    sa.Column('identityId', sa.UUID(), nullable=False),
    sa.Column('channel', sa.String(length=16), nullable=False),
    sa.Column('direction', sa.String(length=8), nullable=False),
    sa.Column('text', sa.Text(), nullable=False),
    sa.Column('file', postgresql.JSON(none_as_null=True, astext_type=sa.Text()), nullable=True),
    sa.Column('at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('authorId', sa.UUID(), nullable=True),
    sa.Column('author', sa.String(), nullable=True),
    sa.Column('auto', sa.Boolean(), nullable=False),
    sa.Column('confirm', sa.Boolean(), nullable=False),
    sa.Column('orderNumber', sa.String(length=16), nullable=True),
    sa.Column('externalId', sa.String(length=500), nullable=True),
    sa.Column('state', sa.String(length=8), nullable=False),
    sa.Column('createdAt', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['authorId'], ['users.id'], ),
    sa.ForeignKeyConstraint(['chatId'], ['chats.id'], ),
    sa.ForeignKeyConstraint(['identityId'], ['chat_identities.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('identityId', 'externalId')
    )
    op.create_index('ix_chat_messages_chat', 'chat_messages', ['chatId', 'at'], unique=False)
    op.create_index(op.f('ix_chat_messages_identityId'), 'chat_messages', ['identityId'], unique=False)
    op.alter_column('stored_files', 'userId',
               existing_type=sa.UUID(),
               nullable=True)


def downgrade() -> None:
    op.alter_column('stored_files', 'userId',
               existing_type=sa.UUID(),
               nullable=False)
    op.drop_index(op.f('ix_chat_messages_identityId'), table_name='chat_messages')
    op.drop_index('ix_chat_messages_chat', table_name='chat_messages')
    op.drop_table('chat_messages')
    op.drop_index(op.f('ix_chat_identities_chatId'), table_name='chat_identities')
    op.drop_table('chat_identities')
    op.drop_index(op.f('ix_chats_waitingSince'), table_name='chats')
    op.drop_index(op.f('ix_chats_lastAt'), table_name='chats')
    op.drop_table('chats')
    op.drop_index('ix_notifications_user', table_name='notifications')
    op.drop_table('notifications')
    op.drop_index('ix_chat_room_messages_room', table_name='chat_room_messages')
    op.drop_table('chat_room_messages')
    op.drop_table('chat_reads')
    op.drop_table('chat_rooms')
