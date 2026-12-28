package models

const (
	ErrorCodeBadUserInput ErrorCode = "BAD_USER_INPUT"
	ErrorCodeNotFound     ErrorCode = "NOT_FOUND"
	ErrorCodeInternal     ErrorCode = "INTERNAL_SERVER_ERROR"
)

type ErrorCode string

type ServiceError struct {
	Code ErrorCode
	Err  error
}

func NewServiceError(code ErrorCode, err error) *ServiceError {
	return &ServiceError{Code: code, Err: err}
}
