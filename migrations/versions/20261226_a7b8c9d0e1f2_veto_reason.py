"""poll_votes.veto_reason: vetoda seçilen sebep

Revision ID: a7b8c9d0e1f2
Revises: f6a7b8c9d0e1
Create Date: 2026-12-26 19:30:00
"""
from alembic import op
import sqlalchemy as sa

revision = 'a7b8c9d0e1f2'
down_revision = 'f6a7b8c9d0e1'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('poll_votes', sa.Column('veto_reason', sa.String(length=16), nullable=True))


def downgrade():
    op.drop_column('poll_votes', 'veto_reason')
