"""Telegram bildirimleri: telegram_links ve notify_state tabloları

Revision ID: a7b8c9d0e1f2
Revises: f6a7b8c9d0e1
Create Date: 2026-12-25 03:30:00
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = 'a7b8c9d0e1f2'
down_revision = 'f6a7b8c9d0e1'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'telegram_links',
        sa.Column('league_id', sa.String(length=32), primary_key=True),
        sa.Column('team_key', sa.String(length=64), primary_key=True),
        sa.Column('chat_id', sa.BigInteger(), nullable=True),
        sa.Column('linked_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('code_hash', sa.String(length=64), nullable=True, unique=True),
        sa.Column('code_expires_at', sa.DateTime(timezone=True), nullable=True),
    )
    op.create_table(
        'notify_state',
        sa.Column('key', sa.String(length=120), primary_key=True),
        sa.Column('value', sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), 'postgresql'), nullable=False),
    )


def downgrade():
    op.drop_table('notify_state')
    op.drop_table('telegram_links')
