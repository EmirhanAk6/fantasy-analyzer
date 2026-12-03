"""Kademeli geçme kuralı: trade_polls.approval_rule ve vote_settings tablosu

Revision ID: e5f6a7b8c9d0
Revises: d4e5f6a7b8c9
Create Date: 2026-12-03 15:30:00
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = 'e5f6a7b8c9d0'
down_revision = 'd4e5f6a7b8c9'
branch_labels = None
depends_on = None

JSON = sa.JSON().with_variant(postgresql.JSONB(), 'postgresql')


def upgrade():
    op.add_column('trade_polls', sa.Column('approval_rule', JSON, nullable=True))
    op.create_table(
        'vote_settings',
        sa.Column('league_id', sa.String(length=32), primary_key=True),
        sa.Column('approval_rule', JSON, nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    )


def downgrade():
    op.drop_table('vote_settings')
    op.drop_column('trade_polls', 'approval_rule')
