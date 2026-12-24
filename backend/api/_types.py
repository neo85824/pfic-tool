from typing import Annotated
from pydantic import Field, StringConstraints
NoNul = r"^[^\x00-\x08\x0b\x0c\x0e-\x1f]*$"
def Name(n): return Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=n, pattern=NoNul)]
def Text_(n): return Annotated[str, StringConstraints(max_length=n, pattern=NoNul)]
Int4 = Annotated[int, Field(ge=-2**31, lt=2**31)]
