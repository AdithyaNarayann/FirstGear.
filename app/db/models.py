"""Central registry of all SQLAlchemy ORM models sharing app.db.base.Base."""

from app.modules.admissions import models as admissions_models  # noqa: F401
from app.modules.assessments import models as assessments_models  # noqa: F401
from app.modules.audit import models as audit_models  # noqa: F401
from app.modules.courses import models as courses_models  # noqa: F401
from app.modules.documents import models as documents_models  # noqa: F401
from app.modules.finance import models as finance_models  # noqa: F401
from app.modules.fleet import models as fleet_models  # noqa: F401
from app.modules.identity import models as identity_models  # noqa: F401
from app.modules.instructors import models as instructors_models  # noqa: F401
from app.modules.lessons import models as lessons_models  # noqa: F401
from app.modules.licensing import models as licensing_models  # noqa: F401
from app.modules.notifications import models as notifications_models  # noqa: F401
from app.modules.payroll import models as payroll_models  # noqa: F401
from app.modules.scheduling import models as scheduling_models  # noqa: F401
from app.modules.settings import models as settings_models  # noqa: F401
from app.modules.students import models as students_models  # noqa: F401
