const { validationResult, matchedData } = require('express-validator');

/** Ends the request with 400 + field errors, or exposes sanitised input as req.valid. */
function validate(req, res, next) {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({
            success: false,
            error: errors.array()[0].msg,
            errors: errors.array().map((e) => ({ field: e.path, message: e.msg })),
        });
    }
    req.valid = matchedData(req, { includeOptionals: true });
    return next();
}

module.exports = { validate };
