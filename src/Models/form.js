import mongoose from "mongoose";

const formSchema = new mongoose.Schema({
    Name: {
        type: String,
        required: true
    },
    Link: {
        type: String,
        required: true
    },
    AssignedUsers: {
        type: Array,
    },
});

const Form = mongoose.model("Form", formSchema);

export default Form;