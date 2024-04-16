import mongoose from "mongoose";

const formSchema = new mongoose.Schema({
    Name: {
        type: String,
        required: true
    },
    ComericalSplitCode: {
        type: String,
        required: true
    },
    ResidintaialSplitCode: {
        type: String,
        required: true
    },
    AssignedUsers: {
        type: Array,
    },
});

const Form = mongoose.model("Form", formSchema);

export default Form;