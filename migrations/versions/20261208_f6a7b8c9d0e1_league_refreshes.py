"""Güncelle düğmesi: league_refreshes ve publisher_status tabloları

Revision ID: f6a7b8c9d0e1
Revises: e5f6a7b8c9d0
Create Date: 2026-12-08 21:10:00
"""
from alembic import op
import sqlalchemy as sa

revision = 'f6a7b8c9d0e1'
down_revision = 'e5f6a7b8c9d0'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'league_refreshes',
        sa.Column('league_id', sa.String(length=32), primary_key=True),
        sa.Column('status', sa.String(length=16), server_default='idle', nullable=False),
        sa.Column('error', sa.String(length=300), nullable=True),
        sa.Column('requested_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('finished_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('refreshed_at', sa.DateTime(timezone=True), nullable=True),
    )
    op.create_table(
        'publisher_status',
        sa.Column('id', sa.Integer(), autoincrement=False, primary_key=True),
        sa.Column('seen_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    )


def downgrade():
    op.drop_table('publisher_status')
    op.drop_table('league_refreshes')
