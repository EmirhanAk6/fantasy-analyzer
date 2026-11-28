"""league_managers.device_hash, poll_votes.device_hash/ip_hash: oylamada cihaz kilidi ve aynı ağ işareti

Revision ID: d4e5f6a7b8c9
Revises: c3d4e5f6a7b8
Create Date: 2026-11-28 19:00:00
"""
from alembic import op
import sqlalchemy as sa

revision = 'd4e5f6a7b8c9'
down_revision = 'c3d4e5f6a7b8'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('league_managers', sa.Column('device_hash', sa.String(length=64), nullable=True))
    op.add_column('league_managers', sa.Column('device_bound_at', sa.DateTime(timezone=True), nullable=True))
    op.create_unique_constraint('uq_league_managers_league_device', 'league_managers', ['league_id', 'device_hash'])
    op.add_column('poll_votes', sa.Column('device_hash', sa.String(length=64), nullable=True))
    op.add_column('poll_votes', sa.Column('ip_hash', sa.String(length=64), nullable=True))


def downgrade():
    op.drop_column('poll_votes', 'ip_hash')
    op.drop_column('poll_votes', 'device_hash')
    op.drop_constraint('uq_league_managers_league_device', 'league_managers', type_='unique')
    op.drop_column('league_managers', 'device_bound_at')
    op.drop_column('league_managers', 'device_hash')
